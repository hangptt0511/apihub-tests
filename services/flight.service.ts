import { ApiClient } from '../core/api-client';
import { ENDPOINTS } from '../core/endpoints';
import * as FS_MODELS from "../models/flight-search.model"
import * as FSP_MODELS from "../models/flight-search-by-pnr.model"
import * as CP_MODELS from "../models/confirm-price.model"
import * as SO_MODELS from "../models/seat-offer.model"
import * as AO_MODELS from "../models/ancillary-offer.model"
import { ApiResponse } from '../core/types';

export class FlightService {
    constructor(
        private readonly apiClient: ApiClient
    ) { }

    async search(request: FS_MODELS.FlightSearchRequest): Promise<ApiResponse<FS_MODELS.FlightSearchResponse[]>> {
        return this.searchRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu, sai enum...), dùng cho negative test */
    async searchRaw(payload: unknown): Promise<ApiResponse<FS_MODELS.FlightSearchResponse[]>> {
        return await this.apiClient.post<unknown, FS_MODELS.FlightSearchResponse[]>({
            url: ENDPOINTS.FLIGHT.SEARCH,
            data: payload,
        });
    }

    /** Tìm chuyến bay theo PNR của booking đã có */
    async searchByPnr(request: FSP_MODELS.FlightSearchByPnrRequest): Promise<ApiResponse<FSP_MODELS.FlightSearchByPnrResponse>> {
        return this.searchByPnrRaw(request);
    }

    /** Gửi payload tùy ý (thiếu field, sai kiểu...), dùng cho negative test */
    async searchByPnrRaw(payload: unknown): Promise<ApiResponse<FSP_MODELS.FlightSearchByPnrResponse>> {
        return await this.apiClient.post<unknown, FSP_MODELS.FlightSearchByPnrResponse>({
            url: ENDPOINTS.FLIGHT.SEARCH_BY_PNR,
            data: payload,
        });
    }

    async seat(payload: SO_MODELS.SeatOfferRequest): Promise<ApiResponse<SO_MODELS.SeatOfferResponse>> {
        return await this.apiClient.post<unknown, SO_MODELS.SeatOfferResponse>({
            url: ENDPOINTS.FLIGHT.SEAT_OFFERS,
            data: payload,
        });
    }

    async ancillaries(payload: AO_MODELS.AncillaryOfferRequest): Promise<ApiResponse<AO_MODELS.AncillaryOfferResponse>> {
        return await this.apiClient.post<unknown, AO_MODELS.AncillaryOfferResponse>({
            url: ENDPOINTS.FLIGHT.ANCILLARY_OFFERS,
            data: payload,
        });
    }

    async confirm_price(payload: CP_MODELS.ConfirmPriceRequest): Promise<ApiResponse<CP_MODELS.QuotationResponse[]>> {
    return await this.apiClient.post<unknown, CP_MODELS.QuotationResponse[]>({
        url: ENDPOINTS.FLIGHT.CONFIRM_PRICE,
        data: payload,
    });
}
}
