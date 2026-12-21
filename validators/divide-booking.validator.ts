import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import * as MODELS from '../models/divide-booking.model';
import { FLIGHT_TICKET_SERVICE_TYPE } from '../models/enums';
import { DivideBookingResponseSchema } from '../schemas/divide-booking.schema';
import { bookingTag, flightKeysOf, same } from '../utils/flight.utils';
import { scenarioTravelerKeyOf, travelerKeysOf, type DivideTraveler } from '../utils/divide.util';
import { flightTicketNumbersOf } from '../utils/refund.util';
import { BaseValidator } from './base.validator';
import { expectBookingUnchanged } from './booking-unchanged.validator';
import { expectFlightsMatch } from './flight-match.validator';
import { expectSameTickets, expectTicketsUnchanged } from './refund-ticket.validator';

/** Validator của DIVIDE (tách hành khách ra PNR mới) */
export class DivideBookingValidator extends BaseValidator<MODELS.DivideBookingResponse> {
    protected readonly name = 'DivideBookingValidator';
    protected readonly schema = DivideBookingResponseSchema;

    /** Response dùng được: có newPnrNumber để Retrieve PNR mới */
    protected assertUsable(data: MODELS.DivideBookingResponse): void {
        if (!data.newPnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing newPnrNumber`);
        }
    }

    /** Gộp envelope + schema, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.DivideBookingResponse>): MODELS.DivideBookingResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /**
     * Mọi hành khách gửi lên và hành khách sang PNR mới (gồm em bé đi kèm) phải có trong Retrieve trước khi tách.
     * Booking có vé FLIGHT (VN, 9G, 1G) thì từng khách sang PNR mới phải có vé; booking không trả vé (VJ) thì không kiểm vé.
     * Dùng expect cứng: thiếu thì dừng flow, không gọi API tách
     */
    validateTravelersFound(pnrNumber: string, before: BookingRetrieveResponse, travelers: DivideTraveler[]): void {
        const hasTickets = flightTicketNumbersOf(before).length > 0;
        const tag = bookingTag(pnrNumber);
        travelers.forEach(({ traveler, booking, tickets }) => {
            const who = `traveler ${traveler.id} (${traveler.travelerType})`;
            expect(booking?.id, `${tag}: retrieve has no ${who} to divide`).toBeTruthy();
            if (hasTickets) expect(tickets.length, `${tag}: retrieve returned no ${FLIGHT_TICKET_SERVICE_TYPE} ticket of ${who}`).toBeGreaterThan(0);
        });
    }

    /** PNR mới khác PNR cũ; oldPnrNumber (nếu có) đúng PNR đã gửi */
    validateMatchesRequest(request: MODELS.DivideBookingRequest, data: MODELS.DivideBookingResponse): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(same(data.newPnrNumber, request.pnrNumber), `${tag}: newPnrNumber (${data.newPnrNumber}) must differ from the divided PNR`)
            .toBe(false);
        if (data.oldPnrNumber) {
            expect.soft(same(data.oldPnrNumber, request.pnrNumber), `${tag}: oldPnrNumber (${data.oldPnrNumber}) != request (${request.pnrNumber})`)
                .toBe(true);
        }
    }

    /**
     * Retrieve PNR cũ sau khi tách: còn đúng các hành khách không tách, mất các hành khách đã tách;
     * status và chuyến bay giữ nguyên; vé FLIGHT của khách không tách giữ nguyên, vé của khách đã tách không còn
     */
    validateOldBooking(pnrNumber: string, before: BookingRetrieveResponse, after: BookingRetrieveResponse, divided: DivideTraveler[]): void {
        const tag = `${bookingTag(pnrNumber)} old PNR`;
        const dividedKeys = divided.map(({ traveler }) => scenarioTravelerKeyOf(traveler));
        const expectedKeys = travelerKeysOf(before).filter((key) => !dividedKeys.includes(key));
        expectSameTravelers(tag, travelerKeysOf(after), expectedKeys);
        expectSameStatusAndFlights(tag, before, after);
        expectSameOrder(tag, before, after);

        const dividedTickets = divided.flatMap(({ tickets }) => tickets);
        const remaining = flightTicketNumbersOf(after);
        dividedTickets.forEach((n) => {
            expect.soft(remaining.some((r) => same(r, n)), `${tag}: ticket ${n} of a divided traveler is still in the old PNR`).toBe(false);
        });
        const flightTickets = (before.tickets ?? []).filter((t) => t.serviceType === FLIGHT_TICKET_SERVICE_TYPE);
        expectTicketsUnchanged(tag, flightTickets, after.tickets ?? [], dividedTickets);
    }

    /**
     * Retrieve PNR mới: đúng các hành khách đã tách (gồm em bé đi kèm); status, chuyến bay và orderNumber giống PNR cũ trước khi tách;
     * vé FLIGHT đúng bằng vé của các khách đã tách (cùng số vé), không có vé FLIGHT khác, ticketType từng vé giống trước khi tách
     */
    validateNewBooking(newPnrNumber: string, before: BookingRetrieveResponse, after: BookingRetrieveResponse, divided: DivideTraveler[]): void {
        const tag = `${bookingTag(newPnrNumber)} new PNR`;
        expectSameTravelers(tag, travelerKeysOf(after), divided.map(({ traveler }) => scenarioTravelerKeyOf(traveler)).sort());
        expectSameStatusAndFlights(tag, before, after);
        expectSameOrder(tag, before, after);
        const dividedTickets = divided.flatMap(({ tickets }) => tickets);
        expectSameTickets(tag, 'new PNR', flightTicketNumbersOf(after), 'divided travelers', dividedTickets);
        // ticketType giữ nguyên như trước khi tách, kể cả "" (không gán cứng TICKETED); vé thiếu đã báo ở trên
        dividedTickets.forEach((n) => {
            const source = (before.tickets ?? []).find((t) => same(t.ticketNumber, n));
            const ticket = (after.tickets ?? []).find((t) => same(t.ticketNumber, n));
            if (!source || !ticket) return;
            expect.soft(ticket.ticketType ?? null, `${tag}: ticket ${n} ticketType (${JSON.stringify(ticket.ticketType ?? null)}) != before (${JSON.stringify(source.ticketType ?? null)})`)
                .toBe(source.ticketType ?? null);
        });
    }

    /**
     * Negative (tách riêng em bé): API phải từ chối. Chưa biết mã lỗi (specs/flows/divide.md Q8) nên chỉ kiểm
     * status 4xx (cứng), result Failed và data null (soft); không kiểm error.code
     */
    validateExpectedFailure(response: ApiResponse<unknown>, tag: string): void {
        const status = Number(response.status);
        expect(status >= 400 && status < 500, `${tag}: status must be 4xx, got ${status}`).toBe(true);
        expect.soft(response.result, `${tag}: result must be "Failed", got ${JSON.stringify(response.result)}`).toBe('Failed');
        expect.soft(response.data ?? null, `${tag}: data must be null, got ${JSON.stringify(response.data)}`).toBeNull();
    }

    /**
     * API tách báo lỗi thì booking phải giữ nguyên: trạng thái, chuyến bay, giá, hành khách và vé giống Retrieve trước khi tách.
     * Lệch nghĩa là hãng đã tách PNR thật trong khi API báo thất bại
     */
    validateUnchangedAfterFailure(
        pnrNumber: string,
        divideResponse: ApiResponse<unknown>,
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} changed although divide returned ${divideResponse.status}`;
        expectBookingUnchanged(tag, before, after);
        expectSameTravelers(tag, travelerKeysOf(after), travelerKeysOf(before));
        expectTicketsUnchanged(tag, before.tickets ?? [], after.tickets ?? []);
    }
}

/** Danh sách hành khách (khoá "<travelerType> <HỌTÊN>") giống nhau, không xét thứ tự */
export function expectSameTravelers(tag: string, actual: string[], expected: string[]): void {
    expected.forEach((key) => {
        expect.soft(actual.includes(key), `${tag}: traveler ${key} is missing`).toBe(true);
    });
    actual.forEach((key) => {
        expect.soft(expected.includes(key), `${tag}: traveler ${key} is not expected`).toBe(true);
    });
}

/** PNR cũ và PNR mới cùng order với booking trước khi tách. Bước 6 không có orderNumber thì không so */
function expectSameOrder(tag: string, before: BookingRetrieveResponse, after: BookingRetrieveResponse): void {
    if (!before.orderNumber) return;
    expect.soft(same(after.orderNumber, before.orderNumber), `${tag} orderNumber: (${after.orderNumber}) != before (${before.orderNumber})`)
        .toBe(true);
}

/** status và chuyến bay giống booking trước khi tách */
function expectSameStatusAndFlights(tag: string, before: BookingRetrieveResponse, after: BookingRetrieveResponse): void {
    expect.soft(after.status, `${tag} status: (${after.status}) != before (${before.status})`).toBe(before.status);
    const expectedFlights = flightKeysOf(before.flightInfo).map((key, i) => ({ label: `itinerary ${i + 1}`, key }));
    expectFlightsMatch(tag, flightKeysOf(after.flightInfo), 'before', expectedFlights);
}
