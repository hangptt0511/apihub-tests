import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/booking-retrieve.model';
import { BookingRetrieveResponseSchema } from '../schemas/booking-retrieve.schema';
import type { CreatedBooking } from '../models/flight-order.model';
import type { PricingExchangeIssueBookingResponse } from '../models/exchange-issue-booking.model';
import { bookingTag, flightKeysOf, segmentKeysOf, toArray } from '../utils/flight.utils';
import { expectOldTicketsExchanged } from './exchanged-ticket.validator';
import { expectFlightInfoPricesConsistent, expectPenaltiesMatch, expectTicketPricesConsistent } from './flight-info-price.validator';
import { expectFlightsMatch } from './flight-match.validator';
import { expectPricesMatch } from './price-match.validator';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { snapshotOfAddOns } from '../utils/add-on.util';
import { expectAddOnsMatch } from './add-on-match.validator';
import { flightTicketNumbersOf } from '../utils/refund.util';
import { BaseValidator } from './base.validator';
import { expectTicketPricesUnchanged, expectTicketsUnchanged, expectTicketTravelersUnchanged } from './refund-ticket.validator';
import { BOOKING_STATUSES, CANCELLED_STATUS, FULLY_REFUNDED_AIRLINE, FULLY_REFUNDED_SYSTEM_STATUS, FULLY_VOIDED_STATUS, FULLY_VOIDED_SYSTEM_STATUS, REFUNDED_BOOKING_STATUS, REFUNDED_STATUS_BY_AIRLINE, REFUNDED_TICKET_TYPE, RETRIEVE_TICKET_CHECK_AIRLINES, TICKET_ISSUED_STATUSES, VOIDED_TICKET_TYPE } from '../models/enums';
import type { IssuedBooking } from '../models/ticket-issue.model';
import { same } from './confirm-price.validator';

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

    /** `exchanged`: booking đã đổi vé, không so giá vé (expectTicketPricesConsistent) */
    validateBusiness(data: MODELS.BookingRetrieveResponse, { exchanged = false }: { exchanged?: boolean } = {}): void {
        const tag = bookingTag(data.pnrNumber);

        expect.soft(data.status, `${tag}: missing status`).toBeTruthy();
        if (data.status) {
            expect.soft(BOOKING_STATUSES, `${tag}: status "${data.status}" is not a known value`)
                .toContain(data.status);
        }
        expect.soft(data.travelers?.length ?? 0, `${tag}: travelers is empty`).toBeGreaterThan(0);
        expect.soft(toArray(data.flightInfo).length, `${tag}: missing flightInfo`).toBeGreaterThan(0);

        if (toArray(data.flightInfo).length === 0) return;
        expectFlightInfoPricesConsistent(tag, toArray(data.flightInfo), true);
        if (!exchanged) expectTicketPricesConsistent(tag, data);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** Booking trả về phải đúng PNR (và hãng, nếu response có) đã yêu cầu. `skipAirline`: không so hãng (đã hoàn tất cả vé) */
    validateMatchesRequest(
        request: MODELS.BookingRetrieveRequest,
        data: MODELS.BookingRetrieveResponse,
        { skipAirline = false }: { skipAirline?: boolean } = {},
    ): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(
            same(data.pnrNumber, request.pnrNumber),
            `${tag}: pnrNumber in response (${data.pnrNumber}) differs from requested PNR`,
        ).toBe(true);
        if (data.airline && !skipAirline) {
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

    /** Điều kiện để chạy bước sau trên vé (đổi vé): booking đã xuất vé. Dùng expect cứng, chưa có vé thì dừng flow */
    validateReadyAfterTicketing(pnrNumber: string, data: MODELS.BookingRetrieveResponse): void {
        expect(
            TICKET_ISSUED_STATUSES,
            `${bookingTag(pnrNumber)}: booking must be ticketed to continue, got status "${data.status}"`,
        ).toContain(data.status);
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

    /** Retrieve sau Exchange: như validateAll, chỉ không so giá vé */
    validateAllExchanged(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data, { exchanged: true });
        return data;
    }

    /**
     * Retrieve sau Exchange: booking vẫn đã xuất vé; chuyến bay (theo segment), giá, hành khách giống newBooking của Exchange.
     * Phí đổi của từng hành khách (pricing, bước tính giá) nằm trong taxes với code PENALTY.
     * Giá tự khớp đã kiểm ở validateBusiness, như mọi lần Retrieve.
     * Hãng thuộc RETRIEVE_TICKET_CHECK_AIRLINES (VN, 9G) thì kiểm thêm tickets: có vé, đủ mọi số vé trong newBooking,
     * vé chuyến bay cũ (`before`: Retrieve bước 6) có ticketType = EXCH.
     */
    validateExchanged(
        request: MODELS.BookingRetrieveRequest,
        before: MODELS.BookingRetrieveResponse,
        newBooking: MODELS.BookingRetrieveResponse,
        data: MODELS.BookingRetrieveResponse,
        pricing: PricingExchangeIssueBookingResponse,
    ): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(TICKET_ISSUED_STATUSES, `${tag}: status "${data.status}" after exchange is not a ticketed status`)
            .toContain(data.status);

        expectFlightsMatch(
            tag,
            segmentKeysOf(data.flightInfo),
            'exchange',
            segmentKeysOf(newBooking.flightInfo).map((key, i) => ({ label: `segment ${i + 1}`, key })),
            'segment',
        );
        expectPricesMatch(tag, snapshotOfFlightInfos(data.flightInfo), 'exchange', snapshotOfFlightInfos(newBooking.flightInfo), {
            detailed: true,
        });

        expectPenaltiesMatch(tag, toArray(data.flightInfo), pricing);

        if (!RETRIEVE_TICKET_CHECK_AIRLINES.includes(request.airline)) return;

        const ticketNumbers = (data.tickets ?? []).map((t) => t.ticketNumber);
        expect.soft(ticketNumbers.length, `${tag}: no ticket after exchange`).toBeGreaterThan(0);
        (newBooking.tickets ?? []).forEach(({ ticketNumber }) => {
            expect.soft(
                ticketNumbers.some((n) => same(n, ticketNumber)),
                `${tag}: ticket ${ticketNumber} from exchange is missing in retrieve`,
            ).toBe(true);
        });
        expectOldTicketsExchanged(tag, request.airline, before, data);
    }

    /**
     * Retrieve sau Refund: envelope + schema, không chạy validateBusiness
     * (tài liệu chưa ghi flightInfo / giá của booking sau khi hoàn vé, hoàn hết vé có thể không còn flightInfo)
     */
    validateAllRefunded(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    /**
     * Retrieve sau Refund.
     * Hoàn tất cả vé (refundAll, provider 1G): status là CANCELLED_STATUS, airline là FULLY_REFUNDED_AIRLINE, tickets rỗng.
     * Hoàn theo listTicket (VN, 9G): status theo hãng, hoàn một phần hay hết vé đều như nhau
     * (REFUNDED_STATUS_BY_AIRLINE: VN TICKETED, 9G HOLD); systemStatus là REFUNDED khi đã hoàn hết vé FLIGHT,
     * giống status khi chỉ hoàn một phần. Vé đã hoàn (FLIGHT và dịch vụ) vẫn còn trong tickets với ticketType REFUNDED_TICKET_TYPE (RFND),
     * mọi vé không chọn (FLIGHT và dịch vụ) giữ nguyên. "Hoàn hết" chỉ tính vé FLIGHT.
     */
    validateRefunded(
        pnrNumber: string,
        refundedTickets: string[],
        before: MODELS.BookingRetrieveResponse,
        data: MODELS.BookingRetrieveResponse,
        { airline, refundAll }: { airline: string; refundAll: boolean },
    ): void {
        const tag = bookingTag(pnrNumber);
        const after = data.tickets ?? [];
        if (refundAll) {
            expect.soft(data.status, `${tag}: status (${data.status}) != expected (${CANCELLED_STATUS})`)
                .toBe(CANCELLED_STATUS);
            expect.soft(data.airline, `${tag}: airline (${data.airline}) != expected (${FULLY_REFUNDED_AIRLINE})`)
                .toBe(FULLY_REFUNDED_AIRLINE);
            expect.soft(after.length, `${tag}: tickets count (${after.length}) != expected (0)`).toBe(0);
            return;
        }

        const allRefunded = flightTicketNumbersOf(before).every((n) => refundedTickets.some((r) => same(r, n)));
        const status = REFUNDED_STATUS_BY_AIRLINE[airline] ?? REFUNDED_BOOKING_STATUS;
        const systemStatus = allRefunded ? FULLY_REFUNDED_SYSTEM_STATUS : status;
        expect.soft(data.status, `${tag}: status (${data.status}) != expected (${status})`)
            .toBe(status);
        expect.soft(data.systemStatus, `${tag}: systemStatus (${data.systemStatus}) != expected (${systemStatus})`)
            .toBe(systemStatus);

        refundedTickets.forEach((n) => {
            const ticket = after.find((t) => same(t.ticketNumber, n));
            expect.soft(ticket, `${tag}: refunded ticket ${n} is missing`).toBeDefined();
            if (!ticket) return;
            expect.soft(ticket.ticketType, `${tag}: ticket ${n} ticketType (${ticket.ticketType}) != expected (${REFUNDED_TICKET_TYPE})`)
                .toBe(REFUNDED_TICKET_TYPE);
        });
        expectTicketsUnchanged(tag, before.tickets ?? [], after, refundedTickets);
    }

    /**
     * Retrieve PNR cũ / PNR mới sau Divide: envelope + schema, không chạy validateBusiness
     * (tài liệu chưa ghi giá của từng PNR sau khi tách). Kiểm hành khách, vé: DivideBookingValidator
     */
    validateAllDivided(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    /**
     * Retrieve sau Void: envelope + schema, không chạy validateBusiness
     * (tài liệu chưa ghi flightInfo / giá của booking sau khi void)
     */
    validateAllVoided(response: ApiResponse<MODELS.BookingRetrieveResponse>): MODELS.BookingRetrieveResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    /**
     * Retrieve sau Void.
     * Void tất cả, không huỷ PNR: status là FULLY_VOIDED_STATUS, systemStatus là FULLY_VOIDED_SYSTEM_STATUS;
     * mọi vé đã void vẫn còn trong tickets, thông tin hành khách giống trước khi void.
     * Có huỷ PNR (cancelPnr): status là CANCELLED_STATUS.
     * Void một phần: mọi vé không chọn (FLIGHT và dịch vụ) giữ nguyên; chưa kiểm status / systemStatus (chờ xác nhận).
     * Void một phần hoặc có huỷ PNR: vé đã void có thể không còn trong tickets (chờ xác nhận).
     * Mọi case: vé đã void còn trong tickets phải có ticketType VOIDED_TICKET_TYPE và voided = true.
     * Mọi vé (FLIGHT và dịch vụ) còn trong tickets, đã void hay không, có giá (price) giống trước khi void.
     * Vé dịch vụ là vé riêng: có trong voidedTickets thì kiểm như vé FLIGHT.
     */
    validateVoided(
        pnrNumber: string,
        voidedTickets: string[],
        before: MODELS.BookingRetrieveResponse,
        data: MODELS.BookingRetrieveResponse,
        { voidAll, cancelPnr }: { voidAll: boolean; cancelPnr: boolean },
    ): void {
        const tag = bookingTag(pnrNumber);
        const after = data.tickets ?? [];
        const beforeTickets = before.tickets ?? [];
        expectTicketPricesUnchanged(tag, beforeTickets, after);
        after
            .filter((t) => voidedTickets.some((n) => same(n, t.ticketNumber)))
            .forEach(({ ticketNumber, ticketType, voided }) => {
                expect.soft(ticketType, `${tag}: ticket ${ticketNumber} ticketType (${ticketType}) != expected (${VOIDED_TICKET_TYPE})`)
                    .toBe(VOIDED_TICKET_TYPE);
                expect.soft(voided, `${tag}: ticket ${ticketNumber} voided (${voided}) != expected (true)`).toBe(true);
            });
        if (voidAll && !cancelPnr) {
            expect.soft(data.status, `${tag}: status (${data.status}) != expected (${FULLY_VOIDED_STATUS})`)
                .toBe(FULLY_VOIDED_STATUS);
            expect.soft(data.systemStatus, `${tag}: systemStatus (${data.systemStatus}) != expected (${FULLY_VOIDED_SYSTEM_STATUS})`)
                .toBe(FULLY_VOIDED_SYSTEM_STATUS);
            voidedTickets.forEach((n) => {
                const isPresent = after.some((t) => same(t.ticketNumber, n));
                expect.soft(isPresent, `${tag}: voided ticket ${n} is missing`).toBe(true);
            });
            expectTicketTravelersUnchanged(tag, before.tickets ?? [], after, voidedTickets);
            return;
        }
        if (cancelPnr) {
            expect.soft(data.status, `${tag}: status (${data.status}) != expected (${CANCELLED_STATUS})`).toBe(CANCELLED_STATUS);
        }
        expectTicketsUnchanged(tag, beforeTickets, after, voidedTickets);
    }

    /** Chuyến bay không đổi so với Create booking: đúng các itinerary của PNR, không thiếu, không thừa */
    validateItinerariesMatchCreated(created: CreatedBooking, data: MODELS.BookingRetrieveResponse): void {
        expectFlightsMatch(
            bookingTag(created.pnrNumber),
            flightKeysOf(data.flightInfo),
            'create',
            created.flightKeys.map((key, i) => ({ label: `itinerary ${i + 1}`, key })),
        );
    }

    /** Giá không đổi so với Create booking: totalPrice và price.total của từng hành khách của PNR */
    validatePricesMatchCreated(created: CreatedBooking, data: MODELS.BookingRetrieveResponse): void {
        const tag = bookingTag(created.pnrNumber);
        expectPricesMatch(tag, snapshotOfFlightInfos(data.flightInfo), 'create', created.price, { detailed: true });
    }

    /** Ghế và dịch vụ giống lúc Create booking, cùng PNR, so cả itineraryId (specs/flows/booking.md 6.6a) */
    validateAddOnsMatchCreated(created: CreatedBooking, data: MODELS.BookingRetrieveResponse): void {
        expectAddOnsMatch(bookingTag(created.pnrNumber), snapshotOfAddOns(data.flightInfo), 'create', created.addOns);
    }
}
