import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/booking-cancel.model';
import { BookingCancellationResponseSchema } from '../schemas/booking-cancel.schema';
import { BaseValidator } from './base.validator';
import { same } from './confirm-price.validator';
import { FlightContext } from '../core/flight-context';
import { CANCELLED_STATUS } from '../models/enums';
import { bookingTag } from '../utils/flight.utils';

export class BookingCancelValidator extends BaseValidator<MODELS.BookingCancellationResponse> {
    protected readonly name = 'BookingCancelValidator';
    protected readonly schema = BookingCancellationResponseSchema;

    /** Response huỷ dùng được: có pnrNumber */
    protected assertUsable(data: MODELS.BookingCancellationResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.BookingCancellationResponse>): MODELS.BookingCancellationResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: MODELS.BookingCancellationResponse): void {
        const tag = bookingTag(data.pnrNumber);
        expect.soft(data.status, `${tag}: status after cancellation must be "${CANCELLED_STATUS}"`).toBe(CANCELLED_STATUS);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** PNR trong response phải là PNR đã yêu cầu huỷ */
    validateMatchesRequest(
        request: MODELS.BookingCancellationRequest,
        data: MODELS.BookingCancellationResponse,
    ): void {
        const tag = bookingTag(request.pnrNumber);
        expect.soft(
            same(data.pnrNumber, request.pnrNumber),
            `${tag}: pnrNumber in response (${data.pnrNumber}) differs from the PNR requested to cancel`,
        ).toBe(true);
    }

    /**
     * Ghi PNR đã huỷ vào context (status CANCEL) để cleanup không huỷ lại.
     * Status khác CANCEL thì không ghi: cleanup vẫn thử huỷ ở teardown. Trả true nếu đã ghi.
     */
    selectAndStore(request: MODELS.BookingCancellationRequest, data: MODELS.BookingCancellationResponse, context: FlightContext): boolean {
        expect(data.pnrNumber?.trim(), `${bookingTag(request.pnrNumber)}: missing pnrNumber in cancel response`).toBeTruthy();
        if (String(data.status) !== CANCELLED_STATUS) return false;
        context.setCancelled(request.pnrNumber);
        return true;
    }
}
