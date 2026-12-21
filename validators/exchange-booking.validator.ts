import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { TICKET_ISSUED_STATUSES } from '../models/enums';
import * as MODELS from '../models/exchange-issue-booking.model';
import { ExchangeIssueBookingResponseSchema } from '../schemas/exchange-issue-booking.schema';
import { exchangeAmountDueOf } from '../utils/exchange.util';
import { bookingTag, flightKeysOf, priceMismatchMessage, round2, same, segmentKeysOf, toArray } from '../utils/flight.utils';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { BaseValidator } from './base.validator';
import { expectBookingUnchanged } from './booking-unchanged.validator';
import { expectFlightInfoPricesConsistent, expectPenaltiesMatch, expectTicketPricesConsistent } from './flight-info-price.validator';
import { expectOldTicketsExchanged } from './exchanged-ticket.validator';
import { expectFlightsMatch } from './flight-match.validator';
import { expectPricesMatch } from './price-match.validator';

const toExpectedFlights = (keys: string[]) => keys.map((key, i) => ({ label: `itinerary ${i + 1}`, key }));

/** Validator của EXCHANGE (đổi vé thật): booking trước (oldBooking) và sau khi đổi (newBooking) */
export class ExchangeBookingValidator extends BaseValidator<MODELS.ExchangeIssueBookingResponse> {
    protected readonly name = 'ExchangeBookingValidator';
    protected readonly schema = ExchangeIssueBookingResponseSchema;

    /** Response dùng được: có oldBooking và newBooking, cả hai có pnrNumber */
    protected assertUsable(data: MODELS.ExchangeIssueBookingResponse): void {
        for (const field of ['oldBooking', 'newBooking'] as const) {
            if (!data[field]?.pnrNumber?.trim()) {
                throw new Error(`[${this.name}] ${field} is missing or has no pnrNumber`);
            }
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.ExchangeIssueBookingResponse>): MODELS.ExchangeIssueBookingResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Đổi vé xong booking mới vẫn ở trạng thái đã xuất vé */
    validateBusiness(data: MODELS.ExchangeIssueBookingResponse): void {
        const status = data.newBooking?.status;
        expect
            .soft(TICKET_ISSUED_STATUSES, `${bookingTag(data.newBooking?.pnrNumber)}: newBooking status "${status}" is not a ticketed status`)
            .toContain(status);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI BOOKING VÀ CHUYẾN MỚI
    // =====================================================================

    /**
     * API đổi vé báo lỗi thì booking phải giữ nguyên: trạng thái, chuyến bay và giá giống Retrieve trước khi đổi.
     * Lệch nghĩa là hãng đã đổi vé thật trong khi API báo thất bại.
     */
    validateUnchangedAfterFailure(
        pnrNumber: string,
        exchangeResponse: ApiResponse<unknown>,
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} changed although exchange returned ${exchangeResponse.status}`;
        expectBookingUnchanged(tag, before, after);
    }

    /** oldBooking là booking trước khi đổi: đúng PNR, chuyến bay và giá không đổi so với Retrieve */
    validateOldBookingMatchesRetrieve(
        pnrNumber: string,
        booking: BookingRetrieveResponse,
        data: MODELS.ExchangeIssueBookingResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} oldBooking`;
        const old = data.oldBooking;
        expect.soft(same(old?.pnrNumber, pnrNumber), `${tag}: pnrNumber ${old?.pnrNumber} differs from requested PNR`).toBe(true);
        expectFlightsMatch(tag, flightKeysOf(old?.flightInfo), 'retrieve', toExpectedFlights(flightKeysOf(booking.flightInfo)));
        expectPricesMatch(
            tag,
            snapshotOfFlightInfos(old?.flightInfo),
            'retrieve',
            snapshotOfFlightInfos(booking.flightInfo),
            { detailed: false },
        );
    }

    /**
     * newBooking bay chuyến mới (replaced.to) thay cho chuyến cũ (replaced.from), các segment khác và hành khách giữ nguyên.
     * from / to là itineraryFlightKey, gồm một hoặc nhiều segment, hai bên có thể khác số segment.
     * So theo segment, không theo itinerary: đổi riêng 1 segment thì API có thể tách chuyến nối thành nhiều itinerary.
     * VN, 9G: vé chuyến bay cũ (Retrieve bước 6) còn trong tickets với ticketType = EXCH.
     */
    validateNewBooking(
        pnrNumber: string,
        booking: BookingRetrieveResponse,
        replaced: { from: string; to: string },
        data: MODELS.ExchangeIssueBookingResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} newBooking`;
        const replacedKeys = replaced.from.split('+');
        const expectedKeys = [
            ...segmentKeysOf(booking.flightInfo).filter((key) => !replacedKeys.includes(key)),
            ...replaced.to.split('+'),
        ];
        expectFlightsMatch(
            tag,
            segmentKeysOf(data.newBooking?.flightInfo),
            'selected',
            expectedKeys.map((key, i) => ({ label: `segment ${i + 1}`, key })),
            'segment',
        );

        const before = booking.travelers ?? [];
        const after = data.newBooking?.travelers ?? [];
        expect.soft(after.length, `${tag} travelers count: (${after.length}) != retrieve (${before.length})`).toBe(before.length);
        before.forEach((t) => {
            const found = after.find((a) => same(a.id, t.id));
            expect.soft(found, `${tag}: traveler ${t.id} is missing`).toBeDefined();
            if (!found) return;
            const fullName = (x: typeof t) => `${x.name?.lastName ?? ''} ${x.name?.firstName ?? ''}`.trim();
            expect.soft(fullName(found), `${tag}: name of traveler ${t.id} changed`).toBe(fullName(t));
            expect.soft(found.travelerType, `${tag}: travelerType of traveler ${t.id} changed`).toBe(t.travelerType);
        });

        expectOldTicketsExchanged(tag, booking.airline, booking, data.newBooking);
    }

    /**
     * Giá trong oldBooking và newBooking tự khớp, cùng rule với Retrieve (expectFlightInfoPricesConsistent); oldBooking so thêm giá vé.
     * newBooking phải có phí đổi của từng hành khách trong taxes (code PENALTY), và totalPrice = oldBooking + tổng amountDue.
     * Phí lấy từ fares[].changePrice.fee ở bước tính giá (pricing), không lấy fee tổng của response (API đang trả sai 0).
     */
    validateBookingPrices(
        pnrNumber: string,
        pricing: MODELS.PricingExchangeIssueBookingResponse,
        data: MODELS.ExchangeIssueBookingResponse,
    ): void {
        const tag = bookingTag(pnrNumber);
        expectFlightInfoPricesConsistent(`${tag} oldBooking`, toArray(data.oldBooking?.flightInfo), false);
        if (data.oldBooking) expectTicketPricesConsistent(`${tag} oldBooking`, data.oldBooking);

        const newInfos = toArray(data.newBooking?.flightInfo);
        expectFlightInfoPricesConsistent(`${tag} newBooking`, newInfos, false);
        expectPenaltiesMatch(`${tag} newBooking`, newInfos, pricing);

        // Tổng giá sau khi đổi = tổng giá trước khi đổi + tiền phải trả ở bước tính giá.
        // Thiếu amountDue: ExchangePricingValidator đã báo
        const amountDue = exchangeAmountDueOf(pricing);
        if (Number.isNaN(amountDue)) return;
        const totalOf = (infos: typeof newInfos) => round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));
        const oldTotal = totalOf(toArray(data.oldBooking?.flightInfo));
        const newTotal = totalOf(newInfos);
        const expected = round2(oldTotal + amountDue);
        expect
            .soft(
                newTotal,
                priceMismatchMessage(
                    `${tag} newBooking flightInfo.totalPrice`,
                    newTotal,
                    `oldBooking (${oldTotal}) + pricing amountDue (${amountDue}) =`,
                    expected,
                ),
            )
            .toBeCloseTo(expected, 2);
    }
}
