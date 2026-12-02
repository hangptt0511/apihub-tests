import { ApiClient } from '../core/api-client';
import { ENDPOINTS } from '../core/endpoints';
import * as FO_MODELS from "../models/flight-order.model"
import { ApiResponse } from '../core/types';
import { Decimal, stringifyJson } from '../utils/json.utils';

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

    // async create(payload: FO_MODELS.FlightOrderRequest): Promise<ApiResponse<FO_MODELS.SuccessBooking>> {
    //     // API bắt buộc totalAmount có dạng thập phân (4236780.0), JSON.stringify không in được nên tự dựng chuỗi
    //     const body = stringifyJson({
    //         ...payload,
    //         confirmPrice: {
    //             ...payload.confirmPrice,
    //             totalAmount: new Decimal(payload.confirmPrice.totalAmount),
    //         },
    //     });

    //     return await this.apiClient.post<string, FO_MODELS.SuccessBooking>({
    //         url: ENDPOINTS.BOOKING.CREATE,
    //         data: body
    //     });
    // }
}
