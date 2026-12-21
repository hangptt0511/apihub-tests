import type { FlightSearchResponse, OriginDestination } from './flight-search.model';

/** Hành trình cần tìm, gồm mọi field của OriginDestination và định danh chặng trong booking (OriginDestinationWithItinerary) */
export interface OriginDestinationWithItinerary extends OriginDestination {
  /** Mã định danh hành trình (itinerary) trong booking (Không bắt buộc) */
  itineraryId?: string;

  /** Mã định danh chặng bay (segment) trong booking (Không bắt buộc) */
  segmentId?: string;
}

/** Request tìm chuyến bay theo PNR (FlightSearchByPnrRequest) */
export interface FlightSearchByPnrRequest {
  /** Hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /** PNR của booking (Bắt buộc) */
  pnrNumber: string;

  /** Danh sách hành trình cần tìm. Tên field số ít theo tài liệu; tài liệu không ghi bắt buộc hay không */
  originDestinations?: OriginDestinationWithItinerary[];
}

/** Response tìm chuyến bay theo PNR: danh sách flight offer, cùng cấu trúc với Search */
export type FlightSearchByPnrResponse = FlightSearchResponse[];
