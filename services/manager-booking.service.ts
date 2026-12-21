import { ApiClient } from '../core/api-client';
import { ENDPOINTS } from '../core/endpoints';
import * as BC_MODELS from '../models/booking-cancel.model';
import * as DB_MODELS from '../models/divide-booking.model';
import * as EX_MODELS from '../models/exchange-issue-booking.model';
import * as RB_MODELS from '../models/rebook.model';
import * as RF_MODELS from '../models/refund.model';
import * as VT_MODELS from '../models/void-ticket.model';
import { ApiResponse } from '../core/types';

export class ManagerBookingService {
    constructor(
        private readonly apiClient: ApiClient
    ) { }

    async cancel(request: BC_MODELS.BookingCancellationRequest): Promise<ApiResponse<BC_MODELS.BookingCancellationResponse>> {
        return this.cancelRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async cancelRaw(payload: unknown): Promise<ApiResponse<BC_MODELS.BookingCancellationResponse>> {
        return await this.apiClient.post<unknown, BC_MODELS.BookingCancellationResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.CANCEL,
            data: payload,
        });
    }

    /** Tính giá đổi booking đã xuất vé, trả pricingKey */
    async pricingExchange(
        request: EX_MODELS.PricingExchangeIssueBookingRequest,
    ): Promise<ApiResponse<EX_MODELS.PricingExchangeIssueBookingResponse>> {
        return this.pricingExchangeRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async pricingExchangeRaw(payload: unknown): Promise<ApiResponse<EX_MODELS.PricingExchangeIssueBookingResponse>> {
        return await this.apiClient.post<unknown, EX_MODELS.PricingExchangeIssueBookingResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.PRICING_EXCHANGE,
            data: payload,
        });
    }

    /** Đổi vé thật: gửi lại request tính giá với pricingKey nhận được, trả booking trước và sau khi đổi */
    async exchange(
        request: EX_MODELS.PricingExchangeIssueBookingRequest,
    ): Promise<ApiResponse<EX_MODELS.ExchangeIssueBookingResponse>> {
        return this.exchangeRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async exchangeRaw(payload: unknown): Promise<ApiResponse<EX_MODELS.ExchangeIssueBookingResponse>> {
        return await this.apiClient.post<unknown, EX_MODELS.ExchangeIssueBookingResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.EXCHANGE,
            data: payload,
        });
    }

    /** Tính giá hoàn vé của booking đã xuất vé, trả pricingKey */
    async pricingRefund(request: RF_MODELS.PricingRefundRequest): Promise<ApiResponse<RF_MODELS.PricingRefundResponse>> {
        return this.pricingRefundRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async pricingRefundRaw(payload: unknown): Promise<ApiResponse<RF_MODELS.PricingRefundResponse>> {
        return await this.apiClient.post<unknown, RF_MODELS.PricingRefundResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.PRICING_REFUND,
            data: payload,
        });
    }

    /** Hoàn vé thật với pricingKey nhận được từ pricingRefund */
    async refund(request: RF_MODELS.SaveRefundRequest): Promise<ApiResponse<RF_MODELS.SaveRefundResponse>> {
        return this.refundRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async refundRaw(payload: unknown): Promise<ApiResponse<RF_MODELS.SaveRefundResponse>> {
        return await this.apiClient.post<unknown, RF_MODELS.SaveRefundResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.REFUND,
            data: payload,
        });
    }

    /** Void vé thật: mọi vé hoặc các vé trong listTicket, có thể huỷ luôn PNR */
    async void(request: VT_MODELS.VoidTicketRequest): Promise<ApiResponse<VT_MODELS.VoidTicketResponse>> {
        return this.voidRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async voidRaw(payload: unknown): Promise<ApiResponse<VT_MODELS.VoidTicketResponse>> {
        return await this.apiClient.post<unknown, VT_MODELS.VoidTicketResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.VOID,
            data: payload,
        });
    }

    /** Tách các hành khách trong travelers ra PNR mới, phần còn lại giữ ở PNR cũ */
    async divide(request: DB_MODELS.DivideBookingRequest): Promise<ApiResponse<DB_MODELS.DivideBookingResponse>> {
        return this.divideRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async divideRaw(payload: unknown): Promise<ApiResponse<DB_MODELS.DivideBookingResponse>> {
        return await this.apiClient.post<unknown, DB_MODELS.DivideBookingResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.DIVIDE,
            data: payload,
        });
    }

    /** Tính giá đặt lại booking, trả flightInfo + pricingKey */
    async pricingRebook(request: RB_MODELS.PricingRebookRequest): Promise<ApiResponse<RB_MODELS.PricingRebookResponse>> {
        return this.pricingRebookRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async pricingRebookRaw(payload: unknown): Promise<ApiResponse<RB_MODELS.PricingRebookResponse>> {
        return await this.apiClient.post<unknown, RB_MODELS.PricingRebookResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.PRICING_REBOOK,
            data: payload,
        });
    }

    /** Đặt lại booking thật với pricingKey nhận được từ pricingRebook, trả booking như Create booking */
    async rebook(request: RB_MODELS.RebookRequest): Promise<ApiResponse<RB_MODELS.RebookResponse>> {
        return this.rebookRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async rebookRaw(payload: unknown): Promise<ApiResponse<RB_MODELS.RebookResponse>> {
        return await this.apiClient.post<unknown, RB_MODELS.RebookResponse>({
            url: ENDPOINTS.MANAGE_BOOKING.REBOOK,
            data: payload,
        });
    }
}
