import type { Price } from './confirm-price.model';
import { SeatType, SeatStatusCode } from './enums';

/**
 * Thông tin định danh chuyến bay và gói giá được chọn
 * (dùng khi chưa có mã đặt chỗ PNR)
 */
export interface FlightOfferIdentification {
  /** Mã session key dùng để theo dõi danh sách flight offers (Bắt buộc) */
  sessionKey: string;

  /** ID của flight offer được chọn (Bắt buộc) */
  flightOfferId: string;

  /** ID của tùy chọn giá vé (fare option) được chọn (Bắt buộc) */
  fareOptionId: string;
}

/**
 * Request lấy danh sách/ưu đãi ghế ngồi (Seat Offer)
 */
export interface SeatOfferRequest {
  /**
   * Mã đặt chỗ (PNR).
   * Loại trừ lẫn nhau với `flightOfferIdentification` (chỉ truyền 1 trong 2: có `pnrNumber` thì không truyền `flightOfferIdentification` và ngược lại).
   */
  pnrNumber?: string;

  /**
   * Thông tin định danh flight offer được chọn.
   * Loại trừ lẫn nhau với `pnrNumber` (bắt buộc khi không có `pnrNumber`).
   */
  flightOfferIdentification?: FlightOfferIdentification;

  /** Mã hãng hàng không (Bắt buộc) */
  airline: string;
}

/** Thông tin chi tiết của một ghế ngồi (Seat Offer) */
export interface SeatOffer {
  /** Thông tin chi tiết giá của ghế */
  price?: Price;

  /** Mã định danh hành trình (itinerary) */
  itineraryId?: string;

  /** Mã định danh chặng bay (segment) */
  segmentId?: string;

  /** Số hàng ghế mà ghế thuộc về */
  rowNumber?: number;

  /** Mã cột ghế trong hàng */
  columnId?: string;

  /**
   * Loại ghế ngồi:
   * EE (Emergency Exit), LR (Limited Recline), BB (Bulkhead Back),
   * BF (Bulkhead Front), OW (Over wing), NE (Near Engine),
   * WI (Window), NO (Normal), IIF (Include Infant Seat), AS / null (Aisle)
   */
  seatType?: SeatType | null;

  /**
   * Mã trạng thái ghế:
   * O / null (không khả dụng), F (khả dụng)
   */
  statusCode?: SeatStatusCode | null;

  /** Tên/mã hiển thị của ghế (Ví dụ: "12A") */
  name?: string;

  /** Mô tả thêm về ghế */
  description?: string;
}

/** Thông tin khoang cabin và danh sách ghế trong khoang */
export interface CabinCompartment {
  /** Mã khoang cabin (Ví dụ: "Y") */
  cabinName?: string;

  /** Danh sách các seat offer trong khoang */
  seatOffers?: SeatOffer[];
}

/** Response trả về của API Seat Offer */
export interface SeatOfferResponse {
  /** Mã session key dùng để theo dõi danh sách seat offers */
  seatSessionKey?: string;

  /** Danh sách các khoang cabin */
  cabinCompartments?: CabinCompartment[];
}
export interface SeatSelection {
    seatIndex: number;      
    itineraryId: string; 
    segmentId: string;
    rowNumber: number;
    columnId: string;
}