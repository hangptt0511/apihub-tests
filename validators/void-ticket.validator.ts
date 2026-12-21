import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { FLIGHT_TICKET_SERVICE_TYPE, VOIDABLE_TICKET_TYPE } from '../models/enums';
import * as MODELS from '../models/void-ticket.model';
import { VoidTicketResponseSchema } from '../schemas/void-ticket.schema';
import { bookingTag, same } from '../utils/flight.utils';
import type { SelectedVoidTicket } from '../utils/void.util';
import { BaseValidator } from './base.validator';
import { expectBookingUnchanged } from './booking-unchanged.validator';
import { expectHasServiceTickets, expectSameTickets, expectTicketPricesUnchanged, expectTicketsUnchanged } from './refund-ticket.validator';

/** Validator của VOID (void vé thật) */
export class VoidTicketValidator extends BaseValidator<MODELS.VoidTicketResponse> {
    protected readonly name = 'VoidTicketValidator';
    protected readonly schema = VoidTicketResponseSchema;

    /** Response dùng được: có pnrNumber và ít nhất một vé đã void */
    protected assertUsable(data: MODELS.VoidTicketResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
        if (!data.voidedTickets?.length) {
            throw new Error(`[${this.name}] voidedTickets is empty`);
        }
    }

    /** Gộp envelope + schema, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.VoidTicketResponse>): MODELS.VoidTicketResponse {
        this.validateEnvelopeSuccess(response);
        return this.validateSchemaNotEmpty(response);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** Phải có vé FLIGHT để void. Dùng expect cứng, không có vé thì dừng flow */
    validateHasTickets(pnrNumber: string, owner: string, ticketNumbers: string[]): void {
        expect(ticketNumbers.length, `${bookingTag(pnrNumber)}: retrieve returned no ${FLIGHT_TICKET_SERVICE_TYPE} ticket of ${owner} to void`)
            .toBeGreaterThan(0);
    }

    /** Booking có ghế / dịch vụ phải có vé dịch vụ để void cùng vé bay. Dùng expect cứng: không có thì dừng flow */
    validateHasServiceTickets(pnrNumber: string, ticketNumbers: string[]): void {
        expectHasServiceTickets(bookingTag(pnrNumber), 'void', ticketNumbers);
    }

    /** Chỉ void được vé (FLIGHT và dịch vụ) có ticketType VOIDABLE_TICKET_TYPE. Dùng expect cứng: có vé khác loại hoặc thiếu ticketType thì dừng flow, không gọi API void */
    validateTicketsVoidable(pnrNumber: string, tickets: SelectedVoidTicket[]): void {
        const invalid = tickets.filter(({ ticketType }) => !same(ticketType, VOIDABLE_TICKET_TYPE));
        const detail = invalid.map(({ ticketNumber, ticketType }) => `${ticketNumber} (${ticketType})`).join(', ');
        expect(invalid.length, `${bookingTag(pnrNumber)}: ticketType before void must be ${VOIDABLE_TICKET_TYPE}, got ${detail}`).toBe(0);
    }

    /**
     * Đúng PNR. voidedTickets đúng bằng các vé đã gửi trong listTicket (vé FLIGHT + vé dịch vụ;
     * void tất cả thì là mọi vé của booking), không thiếu, không thừa
     */
    validateMatchesRequest(request: MODELS.VoidTicketRequest, data: MODELS.VoidTicketResponse): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(same(data.pnrNumber, request.pnrNumber), `${tag}: pnrNumber (${data.pnrNumber}) != request (${request.pnrNumber})`).toBe(true);
        expectSameTickets(tag, 'voidedTickets', data.voidedTickets ?? [], 'request', request.listTicket);
    }

    /**
     * API void báo lỗi thì booking phải giữ nguyên: trạng thái, chuyến bay, giá và vé (gồm giá trên vé) giống Retrieve trước khi void.
     * Lệch nghĩa là hãng đã void vé thật trong khi API báo thất bại.
     */
    validateUnchangedAfterFailure(
        pnrNumber: string,
        voidResponse: ApiResponse<unknown>,
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} changed although void returned ${voidResponse.status}`;
        expectBookingUnchanged(tag, before, after);
        expectTicketsUnchanged(tag, before.tickets ?? [], after.tickets ?? []);
        expectTicketPricesUnchanged(tag, before.tickets ?? [], after.tickets ?? []);
    }
}
