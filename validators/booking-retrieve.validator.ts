import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/booking-retrieve.model';
import { BookingRetrieveResponseSchema } from '../schemas/booking-retrieve.schema';
import type { CreatedBooking, FlightTicket } from '../models/flight-order.model';
import { bookingTag, fareComponentsOf, fareTotalOf, round2, sumPrices, toArray } from '../utils/flight.utils';
import { expectPricesMatch } from './price-match.validator';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { BaseValidator } from './base.validator';
import { BOOKING_STATUSES, CANCELLED_STATUS, RETRIEVE_TICKET_CHECK_AIRLINES, TICKET_ISSUED_STATUSES } from '../models/enums';
import type { IssuedBooking } from '../models/ticket-issue.model';
import { same } from './confirm-price.validator';

/** serviceType của vé dịch vụ; vé chuyến bay là các giá trị còn lại */
const TICKET_SERVICE_TYPE = { SEAT: 'SEAT', ANCILLARY: 'ANCILLARY' } as const;

/** Tổng flightInfo.totalPrice (flightInfo có thể là object hoặc mảng) */
const totalPriceOf = (data: MODELS.BookingRetrieveResponse): number =>
    round2(toArray(data.flightInfo).reduce((s, f) => s + (f.totalPrice ?? 0), 0));

export class BookingRetrieveValidator extends BaseValidator<MODELS.BookingRetrieveResponse> {
    protected readonly name = 'BookingRetrieveValidator';
    protected readonly schema = BookingRetrieveResponseSchema;

    /** Response dùng được: có pnrNumber */
    protected assertUsable(data: MODELS.BookingRetrieveResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: MODELS.BookingRetrieveResponse): void {
        const tag = bookingTag(data.pnrNumber);

        expect.soft(data.status, `${tag}: missing status`).toBeTruthy();
        if (data.status) {
            expect.soft(BOOKING_STATUSES, `${tag}: status "${data.status}" is not a known value`)
                .toContain(data.status);
        }
        expect.soft(data.travelers?.length ?? 0, `${tag}: travelers is empty`).toBeGreaterThan(0);
        expect.soft(toArray(data.flightInfo).length, `${tag}: missing flightInfo`).toBeGreaterThan(0);

        if (toArray(data.flightInfo).length > 0) this.validatePrices(data, tag);
    }

    /**
     * Đối chiếu giá (theo script Postman):
     * - Từng fare: price.total = base + taxes + serviceFee - commission - discount
     * - flightInfo.totalPrice = Σ fares.total + seats + ancillaries
     * - Có vé: vé chuyến bay (serviceType khác SEAT/ANCILLARY) bằng giá fare của đúng hành khách;
     *   tổng mọi vé = totalPrice; tổng vé SEAT = tổng seats; tổng vé ANCILLARY = tổng ancillaries
     */
    private validatePrices(data: MODELS.BookingRetrieveResponse, tag: string): void {
        const infos = toArray(data.flightInfo);
        const fares = infos.flatMap((f) => f.fares ?? []);
        const seatsTotal = sumPrices(infos.flatMap((f) => f.seats ?? []));
        const ancillariesTotal = sumPrices(infos.flatMap((f) => f.ancillaries ?? []));
        const totalPrice = totalPriceOf(data);

        fares.forEach((f) => {
            expect
                .soft(
                    round2(f.price?.total ?? 0),
                    `${tag} Fare of traveler ${f.travelerId}: price.total differs from base + taxes + serviceFee - commission - discount (${fareTotalOf(f.price)}; ${fareComponentsOf(f.price)})`,
                )
                .toBeCloseTo(fareTotalOf(f.price), 2);
        });

        const expectedTotal = round2(sumPrices(fares) + seatsTotal + ancillariesTotal);
        expect
            .soft(totalPrice, `${tag}: flightInfo.totalPrice differs from fares + seats + ancillaries (${expectedTotal})`)
            .toBeCloseTo(expectedTotal, 2);

        const tickets = data.tickets ?? [];
        if (tickets.length === 0) return;

        const priceOf = (t: FlightTicket) => round2(t.price?.total ?? 0);
        const sumOf = (items: FlightTicket[]) => round2(items.reduce((s, t) => s + priceOf(t), 0));
        const seatTickets = tickets.filter((t) => t.serviceType === TICKET_SERVICE_TYPE.SEAT);
        const ancillaryTickets = tickets.filter((t) => t.serviceType === TICKET_SERVICE_TYPE.ANCILLARY);
        const flightTickets = tickets.filter((t) => !seatTickets.includes(t) && !ancillaryTickets.includes(t));

        // Vé chuyến bay: giá bằng fare của đúng hành khách
        flightTickets.forEach((t) => {
            const tt = `${tag} ticket ${t.ticketNumber}`;
            const fare = fares.find((f) => same(f.travelerId, t.travelerId));
            expect.soft(fare, `${tt}: no fare for traveler ${t.travelerId}`).toBeDefined();
            if (fare) {
                expect
                    .soft(priceOf(t), `${tt}: ticket price differs from fare price of traveler ${t.travelerId}`)
                    .toBeCloseTo(round2(fare.price?.total ?? 0), 2);
            }
        });

        const sumTickets = sumOf(tickets);
        expect
            .soft(totalPrice, `${tag}: flightInfo.totalPrice differs from sum of all ticket price.total (${sumTickets})`)
            .toBeCloseTo(sumTickets, 2);
        expect
            .soft(sumOf(seatTickets), `${tag}: sum of SEAT ticket prices differs from sum of flightInfo.seats (${seatsTotal})`)
            .toBeCloseTo(seatsTotal, 2);
        expect
            .soft(sumOf(ancillaryTickets), `${tag}: sum of ANCILLARY ticket prices differs from sum of flightInfo.ancillaries (${ancillariesTotal})`)
            .toBeCloseTo(ancillariesTotal, 2);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** Booking trả về phải đúng PNR (và hãng, nếu response có) đã yêu cầu */
    validateMatchesRequest(
        request: MODELS.BookingRetrieveRequest,
        data: MODELS.BookingRetrieveResponse,
    ): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(
            same(data.pnrNumber, request.pnrNumber),
            `${tag}: pnrNumber in response (${data.pnrNumber}) differs from requested PNR`,
        ).toBe(true);
        if (data.airline) {
            expect.soft(
                same(data.airline, request.airline),
                `${tag}: airline in response (${data.airline}) differs from requested airline (${request.airline})`,
            ).toBe(true);
        }
    }

    /**
     * Retrieve sau Ticket issue: status thuộc TICKET_ISSUED_STATUSES.
     * Hãng thuộc RETRIEVE_TICKET_CHECK_AIRLINES (VN, 9G) thì kiểm thêm tickets: có vé và đủ mọi số vé đã trả ở Ticket issue
     */
    validateTicketIssued(
        request: MODELS.BookingRetrieveRequest,
        issued: IssuedBooking,
        data: MODELS.BookingRetrieveResponse,
    ): void {
        const tag = bookingTag(issued.pnrNumber);
        expect.soft(TICKET_ISSUED_STATUSES, `${tag}: status "${data.status}" after ticket issue is not a ticketed status`)
            .toContain(data.status);

        if (!RETRIEVE_TICKET_CHECK_AIRLINES.includes(request.airline)) return;

        const ticketNumbers = (data.tickets ?? []).map((t) => t.ticketNumber);
        expect.soft(ticketNumbers.length, `${tag}: no ticket after ticket issue`).toBeGreaterThan(0);
        issued.ticketNumbers.forEach((n) => {
            expect.soft(
                ticketNumbers.some((r) => same(r, n)),
                `${tag}: ticket ${n} from ticket issue is missing in retrieve`,
            ).toBe(true);
        });
    }

    /**
     * Retrieve sau Cancel: envelope + schema, không chạy validateBusiness
     * (booking đã huỷ trả flightInfo = null, tickets rỗng nên kiểm travelers / flightInfo / giá không áp dụng)
     */
    validateAllCancelled(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    /**
     * Retrieve sau Cancel: status và systemStatus là CANCELLED_STATUS, không còn vé,
     * travelers giữ nguyên so với Retrieve trước khi huỷ (before, bước 6)
     */
    validateCancelled(
        pnrNumber: string,
        before: MODELS.BookingRetrieveResponse,
        data: MODELS.BookingRetrieveResponse,
    ): void {
        const tag = bookingTag(pnrNumber);
        const beforeTravelers = before.travelers ?? [];
        const afterTravelers = data.travelers ?? [];
        expect.soft(afterTravelers.length, `${tag}: travelers count after cancellation differs from before (${beforeTravelers.length})`)
            .toBe(beforeTravelers.length);
        beforeTravelers.forEach((t) => {
            const after = afterTravelers.find((a) => same(a.id, t.id));
            expect.soft(after, `${tag}: traveler ${t.id} is missing after cancellation`).toBeDefined();
            if (after) {
                const fullName = (x: typeof t) => `${x.name?.lastName ?? ''} ${x.name?.firstName ?? ''}`.trim();
                expect.soft(fullName(after), `${tag}: traveler ${t.id} name changed after cancellation`)
                    .toBe(fullName(t));
                expect.soft(after.travelerType, `${tag}: traveler ${t.id} travelerType changed after cancellation`)
                    .toBe(t.travelerType);
            }
        });

        expect.soft(data.status, `${tag}: status after cancellation must be "${CANCELLED_STATUS}"`)
            .toBe(CANCELLED_STATUS);
        expect.soft(data.systemStatus, `${tag}: systemStatus after cancellation must be "${CANCELLED_STATUS}"`)
            .toBe(CANCELLED_STATUS);
        expect.soft(data.tickets?.length ?? 0, `${tag}: tickets must be empty after cancellation`).toBe(0);
    }

    /** Giá không đổi so với Create booking: totalPrice và price.total của từng hành khách của PNR */
    validatePricesMatchCreated(created: CreatedBooking, data: MODELS.BookingRetrieveResponse): void {
        const tag = bookingTag(created.pnrNumber);
        expectPricesMatch(tag, 'retrieve', snapshotOfFlightInfos(data.flightInfo), 'create', created.price);
    }
}
