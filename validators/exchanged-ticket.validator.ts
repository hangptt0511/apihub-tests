// validators/exchanged-ticket.validator.ts
/**
 * Sau khi đổi vé, mọi vé chuyến bay (serviceType = FLIGHT) của booking trước khi đổi vẫn còn trong tickets
 * với ticketType = EXCH. Chỉ hãng thuộc RETRIEVE_TICKET_CHECK_AIRLINES (VN, 9G), như các kiểm tra vé khác.
 */
import { expect } from '@playwright/test';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { EXCHANGED_TICKET_TYPE, FLIGHT_TICKET_SERVICE_TYPE, RETRIEVE_TICKET_CHECK_AIRLINES } from '../models/enums';
import { same } from '../utils/flight.utils';

/** `before`: Retrieve bước 6 (trước khi đổi); `after`: newBooking hoặc Retrieve sau khi đổi */
export function expectOldTicketsExchanged(
    tag: string,
    airline: string | undefined,
    before: BookingRetrieveResponse,
    after: BookingRetrieveResponse | undefined,
): void {
    if (!RETRIEVE_TICKET_CHECK_AIRLINES.includes(airline ?? '')) return;

    const afterTickets = after?.tickets ?? [];
    const oldTickets = (before.tickets ?? []).filter((t) => t.serviceType === FLIGHT_TICKET_SERVICE_TYPE);
    for (const { ticketNumber } of oldTickets) {
        const found = afterTickets.find((t) => same(t.ticketNumber, ticketNumber));
        expect.soft(!!found, `${tag}: old ticket ${ticketNumber} is missing after exchange`).toBe(true);
        if (!found) continue;
        expect
            .soft(found.ticketType, `${tag}: old ticket ${ticketNumber} ticketType "${found.ticketType}" != "${EXCHANGED_TICKET_TYPE}"`)
            .toBe(EXCHANGED_TICKET_TYPE);
    }
}
