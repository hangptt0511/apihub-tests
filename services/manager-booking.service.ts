import { ApiClient } from '../core/api-client';
import { ENDPOINTS } from '../core/endpoints';
import * as BC_MODELS from '../models/booking-cancel.model';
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
}
