// utils/void.util.ts
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import type { TicketType } from '../models/enums';
import { same } from './flight.utils';

/** Vé được chọn để void và `ticketType` ở Retrieve trước khi void; null = API không trả */
export interface SelectedVoidTicket {
    ticketNumber: string;
    ticketType: TicketType | null;
}

/** `ticketType` của từng vé (FLIGHT hoặc dịch vụ) trong ticketNumbers, đúng thứ tự */
export const selectedVoidTicketsOf = (booking: BookingRetrieveResponse, ticketNumbers: string[]): SelectedVoidTicket[] =>
    ticketNumbers.map((ticketNumber) => ({
        ticketNumber,
        ticketType: booking.tickets?.find((t) => same(t.ticketNumber, ticketNumber))?.ticketType ?? null,
    }));
