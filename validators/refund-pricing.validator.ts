import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import { FLIGHT_TICKET_SERVICE_TYPE } from '../models/enums';
import * as MODELS from '../models/refund.model';
import { PricingRefundResponseSchema } from '../schemas/refund.schema';
import { bookingTag } from '../utils/flight.utils';
import { BaseValidator } from './base.validator';
import { expectHasServiceTickets, expectRefundMatchesRequest, expectRefundTicketsValid } from './refund-ticket.validator';

/** Validator của PRICING_REFUND: giá hoàn từng vé và pricingKey */
export class RefundPricingValidator extends BaseValidator<MODELS.PricingRefundResponse> {
    protected readonly name = 'RefundPricingValidator';
    protected readonly schema = PricingRefundResponseSchema;

    /** Response dùng được: có pnrNumber và ít nhất một vé */
    protected assertUsable(data: MODELS.PricingRefundResponse): void {
        if (!data.pnrNumber?.trim()) {
            throw new Error(`[${this.name}] Missing pnrNumber`);
        }
        if (!data.refundTickets?.length) {
            throw new Error(`[${this.name}] refundTickets is empty`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.PricingRefundResponse>): MODELS.PricingRefundResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Chưa kiểm công thức tiền hoàn thực nhận (refundableAmount, refundableTax, fee): tài liệu không ghi */
    validateBusiness(data: MODELS.PricingRefundResponse): void {
        expectRefundTicketsValid(bookingTag(data.pnrNumber), data.refundTickets ?? []);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /** Đúng PNR và đúng các vé cần hoàn (tickets: vé đã chọn, hoặc mọi vé của booking (FLIGHT + dịch vụ) khi hoàn tất cả) */
    validateMatchesRequest(request: MODELS.PricingRefundRequest, tickets: string[], data: MODELS.PricingRefundResponse): void {
        expectRefundMatchesRequest(request, tickets, data.pnrNumber, data.refundTickets ?? []);
    }

    /** Booking phải có vé FLIGHT (từ Retrieve) để dựng listTicket. Dùng expect cứng, không có vé thì dừng flow */
    validateHasFlightTickets(pnrNumber: string, ticketNumbers: string[]): void {
        expect(ticketNumbers.length, `${bookingTag(pnrNumber)}: retrieve returned no ${FLIGHT_TICKET_SERVICE_TYPE} ticket to refund`)
            .toBeGreaterThan(0);
    }

    /** Booking có ghế / dịch vụ phải có vé dịch vụ để hoàn cùng vé bay. Dùng expect cứng: không có thì dừng flow */
    validateHasServiceTickets(pnrNumber: string, ticketNumbers: string[]): void {
        expectHasServiceTickets(bookingTag(pnrNumber), 'refund', ticketNumbers);
    }

    /** Hoàn một phần: phải tìm được vé của hành khách cần hoàn. Dùng expect cứng để không hoàn nhầm vé */
    validateHasTravelerTickets(pnrNumber: string, traveler: { id: string; travelerType: string }, ticketNumbers: string[]): void {
        expect(
            ticketNumbers.length,
            `${bookingTag(pnrNumber)}: retrieve returned no ${FLIGHT_TICKET_SERVICE_TYPE} ticket of traveler ${traveler.id} (${traveler.travelerType}) to refund`,
        ).toBeGreaterThan(0);
    }

    /** pricingKey bắt buộc cho bước REFUND nên dùng expect cứng */
    selectPricingKey(pnrNumber: string, data: MODELS.PricingRefundResponse): string {
        const pricingKey = data.pricingKey?.trim();
        expect(pricingKey, `${bookingTag(pnrNumber)}: refund pricing returned no pricingKey`).toBeTruthy();
        return pricingKey!;
    }
}
