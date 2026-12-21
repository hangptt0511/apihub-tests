import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import * as MODELS from '../models/refund.model';
import { SaveRefundResponseSchema } from '../schemas/refund.schema';
import { bookingTag } from '../utils/flight.utils';
import { BaseValidator } from './base.validator';
import { expectBookingUnchanged } from './booking-unchanged.validator';
import {
    expectRefundMatchesRequest,
    expectRefundTicketsMatch,
    expectRefundTicketsValid,
    expectTicketsUnchanged,
} from './refund-ticket.validator';

/** Validator của REFUND (hoàn vé thật) */
export class RefundBookingValidator extends BaseValidator<MODELS.SaveRefundResponse> {
    protected readonly name = 'RefundBookingValidator';
    protected readonly schema = SaveRefundResponseSchema;

    /** Response dùng được: có pnrNumber và ít nhất một vé */
    protected assertUsable(data: MODELS.SaveRefundResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
        if (!data.refundTickets?.length) {
            throw new Error(`[${this.name}] refundTickets is empty`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.SaveRefundResponse>): MODELS.SaveRefundResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: MODELS.SaveRefundResponse): void {
        expectRefundTicketsValid(bookingTag(data.pnrNumber), data.refundTickets ?? []);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST VÀ BƯỚC TÍNH GIÁ
    // =====================================================================

    /** Đúng PNR và đúng các vé cần hoàn (tickets: vé đã chọn, hoặc mọi vé của booking (FLIGHT + dịch vụ) khi hoàn tất cả) */
    validateMatchesRequest(request: MODELS.SaveRefundRequest, tickets: string[], data: MODELS.SaveRefundResponse): void {
        expectRefundMatchesRequest(request, tickets, data.pnrNumber, data.refundTickets ?? []);
    }

    /** Vé, số tiền hoàn thật và hành khách của từng vé giống bước PRICING_REFUND */
    validateMatchesPricing(pnrNumber: string, pricing: MODELS.PricingRefundResponse, data: MODELS.SaveRefundResponse): void {
        expectRefundTicketsMatch(bookingTag(pnrNumber), data.refundTickets ?? [], pricing.refundTickets ?? []);
    }

    /**
     * API hoàn vé báo lỗi thì booking phải giữ nguyên: trạng thái, chuyến bay, giá và vé giống Retrieve trước khi hoàn.
     * Lệch nghĩa là hãng đã hoàn vé thật trong khi API báo thất bại.
     */
    validateUnchangedAfterFailure(
        pnrNumber: string,
        refundResponse: ApiResponse<unknown>,
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} changed although refund returned ${refundResponse.status}`;
        expectBookingUnchanged(tag, before, after);
        expectTicketsUnchanged(tag, before.tickets ?? [], after.tickets ?? []);
    }
}
