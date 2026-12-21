import { expect } from '@playwright/test';
import {
    ACCOUNTING_ISSUE_PATH,
    ACCOUNTING_SOURCE,
    ACCOUNTING_SYNC_EVENT,
    EXCHANGE_EVENT_TYPE,
    type AccountingCallRef,
    type AccountingIssueRequest,
} from '../models/accounting-webhook.model';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { ACCOUNTING_TICKET_TYPE, BOOKING_STATUSES, RETRIEVE_TICKET_CHECK_AIRLINES, TICKET_ISSUED_STATUSES } from '../models/enums';
import type { ExchangeIssueBookingResponse, PricingExchangeIssueBookingResponse } from '../models/exchange-issue-booking.model';
import { LOG_FAILURE_STATUS, type ApiLog } from '../models/kibana.model';
import { BookingRetrieveResponseSchema } from '../schemas/booking-retrieve.schema';
import { bookingTag, flightKeysOf, priceMismatchMessage, round2, same, toArray } from '../utils/flight.utils';
import { exchangeAmountDueOf } from '../utils/exchange.util';
import { formatZodIssues } from '../utils/zod-helper';
import { expectFarePricesConsistent } from './flight-info-price.validator';
import { expectFlightsMatch } from './flight-match.validator';

const totalOf = (booking: BookingRetrieveResponse | undefined): number =>
    round2(toArray(booking?.flightInfo).reduce((s, f) => s + (f.totalPrice ?? 0), 0));
const currencyOf = (booking: BookingRetrieveResponse | undefined) =>
    toArray(booking?.flightInfo).find((f) => f.currency)?.currency;

/** Kiểm lần gọi webhook kế toán sau khi đổi vé, đọc từ log Kibana */
export class AccountingWebhookValidator {
    /** Log API hub gọi sang kế toán (không assert), thiếu thì flow chờ thêm */
    syncLogsOf(logs: ApiLog[]): ApiLog[] {
        return logs.filter((log) => log.event === ACCOUNTING_SYNC_EVENT && (log.endpoint ?? '').endsWith(ACCOUNTING_ISSUE_PATH));
    }

    /**
     * Chọn log kế toán của đúng lần gọi trong syncLog (không assert), dùng khi body quá lớn không có trong Kibana.
     * Ghép theo request_size_bytes (hai log cùng giá trị), rồi lấy log gần giờ syncLog nhất. Không có cỡ để ghép thì không chọn.
     */
    matchCallRef(syncLog: ApiLog, refs: AccountingCallRef[]): AccountingCallRef | undefined {
        const size = syncLog.request_size_bytes;
        if (size === undefined || size === null || size === '') return undefined;
        const at = Date.parse(syncLog['@timestamp'] ?? '');
        const distance = (ref: AccountingCallRef) => Math.abs(Date.parse(ref['@timestamp'] ?? '') - at) || 0;
        return refs
            .filter((ref) => ref.traceId && same(ref.requestSizeBytes, size))
            .sort((a, b) => distance(a) - distance(b))[0];
    }

    /** Đổi vé xong phải gọi kế toán đúng một lần và thành công */
    validateCalledOnce(pnrNumber: string, traceId: string, syncLogs: ApiLog[]): void {
        const tag = `${bookingTag(pnrNumber)} accounting webhook`;
        expect.soft(syncLogs.length, `${tag}: called ${syncLogs.length} times, expected 1 (${traceId})`).toBe(1);
        const failed = syncLogs.filter((log) => log.status === LOG_FAILURE_STATUS).length;
        expect.soft(failed, `${tag}: ${failed} call(s) failed (${traceId})`).toBe(0);
    }

    /** Body gửi kế toán khớp kết quả đổi vé: thông tin booking theo newBooking, totalPrice = tổng amountDue của bước Exchange pricing */
    validateExchangeBody(
        pnrNumber: string,
        body: AccountingIssueRequest,
        exchanged: ExchangeIssueBookingResponse,
        pricing: PricingExchangeIssueBookingResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} accounting body`;
        const { newBooking } = exchanged;
        const payload = body.payload;
        const expectSame = (field: string, actual: unknown, expected: unknown) =>
            expect.soft(actual ?? null, `${tag} ${field}: (${actual ?? '-'}) != expected (${expected ?? '-'})`).toBe(expected ?? null);

        expectSame('eventType', body.eventType, EXCHANGE_EVENT_TYPE);
        expectSame('source', body.source, ACCOUNTING_SOURCE);
        expectSame('orderNumber', body.orderNumber, newBooking?.orderNumber);
        expectSame('payload.orderNumber', payload?.orderNumber, newBooking?.orderNumber);
        expectSame('payload.pnrNumber', payload?.pnrNumber, newBooking?.pnrNumber);
        expectSame('payload.airline', payload?.airline, newBooking?.airline);
        expectSame('payload.status', payload?.status, newBooking?.status);
        expectSame('currency', currencyOf(payload), currencyOf(newBooking));

        this.validatePayload(tag, payload);

        // Thiếu amountDue ở bước tính giá: ExchangePricingValidator đã báo
        const actual = totalOf(payload);
        const expected = exchangeAmountDueOf(pricing);
        if (!Number.isNaN(expected)) {
            expect
                .soft(actual, priceMismatchMessage(`${tag} totalPrice`, actual, 'pricing sum of amountDue', expected))
                .toBeCloseTo(expected, 2);
        }

        expectFlightsMatch(
            tag,
            flightKeysOf(payload?.flightInfo),
            'exchange',
            flightKeysOf(newBooking?.flightInfo).map((key, i) => ({ label: `itinerary ${i + 1}`, key })),
        );
        this.expectTravelersMatch(tag, payload, newBooking);
        this.expectTicketsMatch(tag, payload, newBooking);
    }

    /**
     * Kiểm riêng payload như Retrieve: schema, status, travelers, flightInfo, từng fare bằng tổng thành phần.
     * Schema sai cũng là lỗi soft, không throw: checkExchangeAccounting bắt mọi lỗi throw và chỉ warn.
     * Không so totalPrice với tổng fares / tổng giá vé như Retrieve: totalPrice ở đây là tiền đổi vé, đã so với tổng amountDue.
     */
    private validatePayload(tag: string, payload?: BookingRetrieveResponse): void {
        const schema = BookingRetrieveResponseSchema.safeParse(payload);
        const issues = schema.success ? '' : formatZodIssues(schema.error, payload);
        expect.soft(schema.success, `${tag}: payload schema validation failed: ${issues}`).toBe(true);

        const status = payload?.status;
        expect.soft(BOOKING_STATUSES, `${tag}: status "${status}" is not a known value`).toContain(status);
        expect.soft(TICKET_ISSUED_STATUSES, `${tag}: status "${status}" after exchange is not a ticketed status`).toContain(status);
        expect.soft(payload?.travelers?.length ?? 0, `${tag}: travelers is empty`).toBeGreaterThan(0);

        const infos = toArray(payload?.flightInfo);
        expect.soft(infos.length, `${tag}: missing flightInfo`).toBeGreaterThan(0);
        expectFarePricesConsistent(tag, infos, false);
    }

    /**
     * Hãng thuộc RETRIEVE_TICKET_CHECK_AIRLINES (VN, 9G): có vé và đủ mọi vé ticketType = OPEN trong newBooking.
     * Kế toán chỉ nhận vé OPEN: vé cũ đã đổi (EXCH...) trong newBooking không gửi.
     */
    private expectTicketsMatch(tag: string, payload?: BookingRetrieveResponse, newBooking?: BookingRetrieveResponse): void {
        if (!RETRIEVE_TICKET_CHECK_AIRLINES.includes(newBooking?.airline ?? '')) return;

        const ticketNumbers = (payload?.tickets ?? []).map((t) => t.ticketNumber);
        expect.soft(ticketNumbers.length, `${tag}: no ticket after exchange`).toBeGreaterThan(0);
        const openTickets = (newBooking?.tickets ?? []).filter((t) => t.ticketType === ACCOUNTING_TICKET_TYPE);
        for (const { ticketNumber } of openTickets) {
            const found = ticketNumbers.some((n) => same(n, ticketNumber));
            expect.soft(found, `${tag}: ticket ${ticketNumber} from exchange is missing in accounting`).toBe(true);
        }
    }

    /** Message không in tên khách */
    private expectTravelersMatch(tag: string, payload?: BookingRetrieveResponse, newBooking?: BookingRetrieveResponse): void {
        const actual = payload?.travelers ?? [];
        const expected = newBooking?.travelers ?? [];
        expect.soft(actual.length, `${tag} travelers count: (${actual.length}) != newBooking (${expected.length})`).toBe(expected.length);
        for (const t of expected) {
            const found = actual.find((a) => same(a.id, t.id));
            expect.soft(!!found, `${tag}: traveler ${t.id} is missing`).toBe(true);
            if (!found) continue;
            const sameName = found.name?.firstName === t.name?.firstName && found.name?.lastName === t.name?.lastName;
            expect.soft(sameName, `${tag}: name of traveler ${t.id} differs from newBooking`).toBe(true);
            expect.soft(found.travelerType, `${tag}: travelerType of traveler ${t.id} differs from newBooking`).toBe(t.travelerType);
        }
    }
}
