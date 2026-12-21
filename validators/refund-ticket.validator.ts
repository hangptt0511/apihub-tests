import { expect } from '@playwright/test';
import type { FlightTicket } from '../models/flight-order.model';
import type { BaseRefundRequest, RefundTicket } from '../models/refund.model';
import { bookingTag, fareTotalMismatchMessage, fareTotalOf, priceMismatchMessage, round2, same } from '../utils/flight.utils';

// Phép kiểm RefundTicket dùng chung cho PRICING_REFUND và REFUND

const ticketTag = (tag: string, ticket: RefundTicket): string => `${tag} ticket ${ticket.ticketNumber}`;

/** Từng vé có số vé, không trùng; tiền hoàn, thuế hoàn, phí không âm; các mã tiền tệ trong một vé giống nhau */
export function expectRefundTicketsValid(tag: string, tickets: RefundTicket[]): void {
    tickets.forEach((ticket, i) => {
        const tt = ticketTag(tag, ticket);
        const { refundableAmount, refundableTax, fee } = ticket;

        expect.soft(ticket.ticketNumber.trim(), `${tag}: refund ticket ${i + 1} missing ticketNumber`).toBeTruthy();
        const isDuplicate = tickets.slice(0, i).some((t) => same(t.ticketNumber, ticket.ticketNumber));
        expect.soft(isDuplicate, `${tt}: duplicated in refund tickets`).toBe(false);

        expect.soft(refundableAmount.amount, `${tt}: refundableAmount must be >= 0, got ${refundableAmount.amount}`)
            .toBeGreaterThanOrEqual(0);
        expect.soft(refundableTax.amount, `${tt}: refundableTax must be >= 0, got ${refundableTax.amount}`)
            .toBeGreaterThanOrEqual(0);
        if (fee != null) {
            expect.soft(fee, `${tt}: fee must be >= 0, got ${fee}`).toBeGreaterThanOrEqual(0);
        }

        const currencies = new Set([ticket.currency, refundableAmount.currency, refundableTax.currency].filter(Boolean));
        expect.soft(currencies.size, `${tt}: currencies must be the same, got ${[...currencies].join(', ')}`)
            .toBeLessThanOrEqual(1);
    });
}

/**
 * PNR đúng với request. Danh sách vé đúng bằng vé cần hoàn (requested: vé FLIGHT + vé dịch vụ đã gửi;
 * hoàn tất cả bằng refundAllTicket = true thì là mọi vé của booking), không thiếu, không thừa
 */
export function expectRefundMatchesRequest(
    request: BaseRefundRequest & { refundAllTicket?: boolean },
    requested: string[],
    pnrNumber: string | undefined,
    tickets: RefundTicket[],
): void {
    const tag = bookingTag(request.pnrNumber);
    expect.soft(same(pnrNumber, request.pnrNumber), `${tag}: pnrNumber in response (${pnrNumber}) differs from the PNR requested to refund`)
        .toBe(true);

    const actual = tickets.map((t) => t.ticketNumber);
    expectSameTickets(tag, 'response', actual, request.refundAllTicket ? 'booking' : 'request', requested);
}

/** Vé đã hoàn (REFUND) giống vé đã tính giá (PRICING_REFUND): cùng danh sách, cùng tiền hoàn, thuế hoàn, phí, tiền tệ, hành khách */
export function expectRefundTicketsMatch(tag: string, refunded: RefundTicket[], priced: RefundTicket[]): void {
    expectSameTickets(tag, 'refund', refunded.map((t) => t.ticketNumber), 'pricing', priced.map((t) => t.ticketNumber));

    refunded.forEach((ticket) => {
        const source = priced.find((t) => same(t.ticketNumber, ticket.ticketNumber));
        if (!source) return;
        const tt = ticketTag(tag, ticket);
        const expectAmount = (field: string, actual: number, expected: number) =>
            expect.soft(actual, priceMismatchMessage(`${tt} ${field}`, actual, 'pricing', expected)).toBeCloseTo(expected, 2);

        expectAmount('refundableAmount', ticket.refundableAmount.amount, source.refundableAmount.amount);
        expectAmount('refundableTax', ticket.refundableTax.amount, source.refundableTax.amount);
        // fee không bắt buộc: thiếu coi như không có phí
        expectAmount('fee', ticket.fee ?? 0, source.fee ?? 0);
        expect.soft(ticket.currency ?? null, `${tt}: currency (${ticket.currency}) != pricing (${source.currency})`)
            .toBe(source.currency ?? null);
        expectSameTraveler(tt, ticket.travelerInfo, source.travelerInfo);
    });
}

/**
 * Vé vẫn của cùng hành khách: id, họ tên, travelerType giống bước tính giá.
 * Bước tính giá không trả travelerInfo thì không có gì để so.
 */
function expectSameTraveler(tag: string, refunded: RefundTicket['travelerInfo'] | null, priced: RefundTicket['travelerInfo'] | null): void {
    if (!priced) return;
    expect.soft(refunded ?? undefined, `${tag}: travelerInfo is missing in refund but present in pricing`).toBeDefined();
    if (!refunded) return;

    const fullName = ({ name }: NonNullable<RefundTicket['travelerInfo']>) => `${name?.lastName ?? ''} ${name?.firstName ?? ''}`.trim();
    expect.soft(refunded.id, `${tag}: travelerInfo.id (${refunded.id}) != pricing (${priced.id})`).toBe(priced.id);
    expect.soft(fullName(refunded), `${tag}: travelerInfo.name (${fullName(refunded)}) != pricing (${fullName(priced)})`).toBe(fullName(priced));
    expect.soft(refunded.travelerType ?? null, `${tag}: travelerInfo.travelerType (${refunded.travelerType}) != pricing (${priced.travelerType})`)
        .toBe(priced.travelerType ?? null);
}

/** Các vé trước đó vẫn còn và giữ nguyên ticketType; vé có số trong `ignored` (vé đã hoàn) thì bỏ qua */
export function expectTicketsUnchanged(
    tag: string,
    before: FlightTicket[],
    after: FlightTicket[],
    ignored: string[] = [],
): void {
    before
        .filter((t) => t.ticketNumber && !ignored.some((n) => same(n, t.ticketNumber)))
        .forEach(({ ticketNumber, ticketType }) => {
            const found = after.find((t) => same(t.ticketNumber, ticketNumber));
            expect.soft(found, `${tag}: ticket ${ticketNumber} is missing`).toBeDefined();
            if (!found) return;
            expect.soft(found.ticketType ?? null, `${tag}: ticket ${ticketNumber} ticketType (${found.ticketType}) != before (${ticketType})`)
                .toBe(ticketType ?? null);
        });
}

/** Field hành khách trên vé */
const TICKET_TRAVELER_FIELDS = ['travelerId', 'travelerType', 'lastName', 'firstName', 'fullName'] as const;

/** Các vé `ticketNumbers` vẫn của cùng hành khách như trước đó. Vé không còn trong `after` thì bỏ qua (kiểm riêng) */
export function expectTicketTravelersUnchanged(
    tag: string,
    before: FlightTicket[],
    after: FlightTicket[],
    ticketNumbers: string[],
): void {
    ticketNumbers.forEach((n) => {
        const source = before.find((t) => same(t.ticketNumber, n));
        const ticket = after.find((t) => same(t.ticketNumber, n));
        if (!source || !ticket) return;
        TICKET_TRAVELER_FIELDS.forEach((field) => {
            expect.soft(ticket[field] ?? null, `${tag}: ticket ${n} ${field} (${ticket[field]}) != before (${source[field]})`)
                .toBe(source[field] ?? null);
        });
    });
}

/**
 * Giá trên vé (price) giống trước đó, ghép theo số vé: chỉ so currency và total, không so riêng từng thành phần.
 * Trước đó không có price / total thì không so phần đó; trước có mà sau thiếu là lỗi.
 * Vé không còn trong `after` thì bỏ qua (kiểm riêng).
 * Giá sau phải tự khớp: price.total = base + taxes + serviceFee - commission - discount
 * (vé không có base lẫn taxes thì không kiểm phần này)
 */
export function expectTicketPricesUnchanged(tag: string, before: FlightTicket[], after: FlightTicket[]): void {
    before.forEach(({ ticketNumber, price: source }) => {
        const ticket = ticketNumber ? after.find((t) => same(t.ticketNumber, ticketNumber)) : undefined;
        if (!ticket || !source) return;
        const tt = `${tag}: ticket ${ticketNumber} price`;
        const { price } = ticket;
        expect.soft(price ?? undefined, `${tt} is missing but present before`).toBeDefined();
        if (!price) return;

        // Thành phần phải cộng đúng bằng total
        if (price.base != null || price.taxes != null) {
            expect.soft(round2(price.total ?? 0), fareTotalMismatchMessage(`${tag} ticket ${ticketNumber}`, price))
                .toBeCloseTo(fareTotalOf(price), 2);
        }

        if (source.currency) {
            expect.soft(price.currency ?? null, `${tt}.currency (${price.currency}) != before (${source.currency})`).toBe(source.currency);
        }
        const expected = source.total;
        if (expected == null) return;
        const actual = price.total;
        expect.soft(actual ?? undefined, `${tt}.total is missing but present before (${expected})`).toBeDefined();
        if (actual == null) return;
        expect.soft(actual, priceMismatchMessage(`${tt}.total`, actual, 'before', expected)).toBeCloseTo(expected, 2);
    });
}

/**
 * Booking có mua ghế / dịch vụ phải có vé dịch vụ (serviceType khác FLIGHT) để gửi cùng vé bay.
 * Dùng expect cứng: không có thì dừng flow, không gọi API (void / hoàn vé)
 */
export function expectHasServiceTickets(tag: string, action: string, ticketNumbers: string[]): void {
    expect(ticketNumbers.length, `${tag}: booking has add-ons but retrieve returned no service ticket to ${action}`).toBeGreaterThan(0);
}

/** Mọi vé của `expected` đều có trong `actual` */
export function expectTicketsIncluded(tag: string, step: string, actual: string[], source: string, expected: string[]): void {
    expected.forEach((n) => {
        expect.soft(actual.some((a) => same(a, n)), `${tag}: ticket ${n} from ${source} is missing in ${step}`).toBe(true);
    });
}

/** Hai danh sách số vé giống nhau, không xét thứ tự */
export function expectSameTickets(tag: string, step: string, actual: string[], source: string, expected: string[]): void {
    expectTicketsIncluded(tag, step, actual, source, expected);
    actual.forEach((n) => {
        expect.soft(expected.some((e) => same(e, n)), `${tag}: ticket ${n} in ${step} is not in ${source}`).toBe(true);
    });
}
