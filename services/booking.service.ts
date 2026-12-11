import { ApiClient } from '../core/api-client';
import { ENDPOINTS } from '../core/endpoints';
import * as FO_MODELS from "../models/flight-order.model"
import * as BR_MODELS from '../models/booking-retrieve.model';
import * as TI_MODELS from '../models/ticket-issue.model';
import { ApiResponse } from '../core/types';

export class BookingService {
    constructor(
        private readonly apiClient: ApiClient
    ) { }

    async create(payload: FO_MODELS.FlightOrderRequest): Promise<ApiResponse<FO_MODELS.SuccessBooking>> {
        return await this.apiClient.post<unknown, FO_MODELS.SuccessBooking>({
            url: ENDPOINTS.BOOKING.CREATE,
            data: payload,
        });
    }

    async retrieve(payload: BR_MODELS.BookingRetrieveRequest): Promise<ApiResponse<BR_MODELS.BookingRetrieveResponse>> {
       return await this.apiClient.post<unknown, BR_MODELS.BookingRetrieveResponse>({
            url: ENDPOINTS.BOOKING.RETRIEVE,
            data: payload,
        });
    }

    async issue(request: TI_MODELS.TicketIssueRequest): Promise<ApiResponse<TI_MODELS.TicketIssueResponse>> {
        return this.issueRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async issueRaw(payload: unknown): Promise<ApiResponse<TI_MODELS.TicketIssueResponse>> {
        return await this.apiClient.post<unknown, TI_MODELS.TicketIssueResponse>({
            url: ENDPOINTS.BOOKING.ISSUE,
            data: payload,
        });
    }
}
