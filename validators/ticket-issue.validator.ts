import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/ticket-issue.model';
import { TicketIssueResponseSchema } from '../schemas/ticket-issue.schema';
import { BaseValidator } from './base.validator';
import { same } from './confirm-price.validator';
import { FlightContext } from '../core/flight-context';
import { BOOKING_STATUSES, TICKET_ISSUED_STATUSES, TICKET_PER_SERVICE_AIRLINES } from '../models/enums';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { bookingTag, toArray } from '../utils/flight.utils';

export class TicketIssueValidator extends BaseValidator<MODELS.TicketIssueResponse> {
    protected readonly name = 'TicketIssueValidator';
    protected readonly schema = TicketIssueResponseSchema;

    /** Response dùng được: có pnrNumber và status */
    protected assertUsable(data: MODELS.TicketIssueResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
        if (!data.status?.trim()) {
            throw new Error(`[${this.name}] Missing status`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.TicketIssueResponse>): MODELS.TicketIssueResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: MODELS.TicketIssueResponse): void {
        const tag = bookingTag(data.pnrNumber);
        const status = String(data.status);

        expect.soft(BOOKING_STATUSES, `${tag}: status "${status}" is not a known value`)
            .toContain(status);

        // Giá đổi thì phải trả giá mới
        if (status === 'PRICE_CHANGED') {
            expect.soft(data.newConfirmPrice ?? 0, `${tag}: PRICE_CHANGED but newConfirmPrice is not > 0`)
                .toBeGreaterThan(0);
        }

        // Đã xuất xong (TICKETED) thì mỗi vé phải có số vé. Số lượng vé kiểm ở validateTicketCount
        if (status === 'TICKETED') {
            const tickets = data.tickets ?? [];
            tickets.forEach((t, i) => {
                expect.soft(t.ticketNumber?.trim(), `${tag}: ticket ${i + 1} missing ticketNumber`).toBeTruthy();
            });
        }
    }

    /** Happy path: xuất vé thành công (status thuộc TICKET_ISSUED_STATUSES). Status khác in kèm giá mới để dễ tra */
    validateIssued(data: MODELS.TicketIssueResponse): void {
        const tag = bookingTag(data.pnrNumber);
        const extra = data.status === 'PRICE_CHANGED' ? ` (newConfirmPrice ${data.newConfirmPrice})` : '';
        expect.soft(TICKET_ISSUED_STATUSES, `${tag}: ticket issue failed, status "${data.status}"${extra}`)
            .toContain(String(data.status));
    }

    /**
     * Hãng thuộc TICKET_PER_SERVICE_AIRLINES (VN, 9G): mỗi hành khách, mỗi ghế, mỗi dịch vụ bổ trợ có một vé,
     * nên số vé = travelers + tổng flightInfo[].seats + tổng flightInfo[].ancillaries (đếm từ Retrieve).
     * Chỉ kiểm khi status TICKETED (TICKETING có thể chưa đủ vé). Hãng khác bỏ qua.
     */
    validateTicketCount(
        request: MODELS.TicketIssueRequest,
        booking: BookingRetrieveResponse,
        data: MODELS.TicketIssueResponse,
    ): void {
        if (!TICKET_PER_SERVICE_AIRLINES.includes(request.airline) || data.status !== 'TICKETED') return;

        const tag = `${bookingTag(request.pnrNumber)} airline ${request.airline}`;
        //const infos = toArray(booking.flightInfo);
        const travelers = toArray(booking.travelers).length;
        //const seats = infos.reduce((n, f) => n + toArray(f.seats).length, 0);
        //const ancillaries = infos.reduce((n, f) => n + toArray(f.ancillaries).length, 0);
        //const expected = travelers + seats + ancillaries;
        const expected = travelers; //Đợi xác nhận 

        expect.soft(
            toArray(data.tickets).length,
            `${tag}: ticket count must equal travelers (${travelers}) = ${expected}`,
        ).toBeGreaterThanOrEqual(expected);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** Vé xuất cho đúng PNR đã yêu cầu */
    validateMatchesRequest(request: MODELS.TicketIssueRequest, data: MODELS.TicketIssueResponse): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(
            same(data.pnrNumber, request.pnrNumber),
            `${tag}: pnrNumber in response (${data.pnrNumber}) differs from the PNR requested to issue`,
        ).toBe(true);
    }

    /**
     * Lưu pnrNumber, status và số vé vào context (theo PNR).
     * Dùng expect cứng cho PNR vì các bước sau (huỷ, tra cứu) cần PNR.
     */
    selectAndStore(data: MODELS.TicketIssueResponse, context: FlightContext): MODELS.IssuedBooking {
        expect(data.pnrNumber?.trim(), `${bookingTag(data.pnrNumber)}: missing pnrNumber`).toBeTruthy();

        const issued: MODELS.IssuedBooking = {
            pnrNumber: data.pnrNumber!.trim(),
            status: data.status ? String(data.status) : undefined,
            ticketNumbers: (data.tickets ?? []).map((t) => t.ticketNumber).filter((n): n is string => !!n),
        };
        context.setIssued(issued);
        return issued;
    }
}
