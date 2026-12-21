import type { BookingRetrieveResponse } from './booking-retrieve.model';
import type { TravelerType } from './enums';
import type { FlightOfferIdentification } from './seat-offer.model';

/** Định danh một chặng bay (SegmentIdentifier) */
export interface SegmentIdentifier {
  /** Mã định danh hành trình (itinerary) (Bắt buộc) */
  itineraryId: string;

  /** Mã định danh chặng bay (segment) (Bắt buộc) */
  segmentId: string;
}

/**
 * Chặng bay mới (ExchangeSegment): itineraryId / segmentId là của flight offer mới đã chọn,
 * kèm khoá của offer đó
 */
export interface ExchangeSegment extends SegmentIdentifier {
  /** Khoá của flight offer mới. Tài liệu không ghi bắt buộc hay không */
  flightOfferIdentification?: FlightOfferIdentification;
}

/** Chặng cũ bị thay thế (CancelSegment): itineraryId / segmentId là của booking hiện tại */
export type CancelSegment = SegmentIdentifier;

/** Phần chung của các request đổi booking đã xuất vé (BaseExchangeIssueBookingRequest) */
export interface BaseExchangeIssueBookingRequest {
  /** PNR của booking cần đổi (Bắt buộc) */
  pnrNumber: string;

  /** Hãng hàng không của booking cần đổi (Bắt buộc) */
  airline: string;

  /** Thông tin mới: các chặng của chuyến bay mới (Không bắt buộc) */
  exchangeSegments?: ExchangeSegment[];

  /** Thông tin cũ: các chặng của booking bị thay thế (Không bắt buộc) */
  cancelSegments?: CancelSegment[];
}

/**
 * Request tính giá đổi booking đã xuất vé (PricingExchangeIssueBookingRequest).
 * Tài liệu ghi "giống SegmentIdentifier" (không có pnrNumber / airline);
 * ở đây hiểu là giống BaseExchangeIssueBookingRequest, xác nhận lại với BA
 */
export interface PricingExchangeIssueBookingRequest extends BaseExchangeIssueBookingRequest {
  /** Khoá giá (Bắt buộc). PRICING_EXCHANGE truyền "", EXCHANGE truyền khoá nhận từ response PRICING_EXCHANGE */
  pricingKey: string;
}

/** Chi tiết giá đổi vé của một hành khách (ExchangePrice) */
export interface ExchangePrice {
  /** Mã tiền tệ (Ví dụ: "VND") */
  currency?: string;

  /** Phí đổi. Tài liệu ghi string, response thực tế trả số */
  fee?: number | string;

  /** Giá vé cũ của hành khách, không gồm ghế, dịch vụ. Chỉ tính phần cần đổi, không phải mọi itinerary của booking */
  oldPrice?: number;

  /** Giá mới: price.total của hành khách trong fareOption đã chọn (Flight search by PNR) + fee; thấp hơn oldPrice thì bằng oldPrice */
  newPrice?: number;

  /** Số tiền phải trả: amountDue = newPrice - oldPrice (newPrice đã gồm fee), tối thiểu bằng fee */
  amountDue?: number;
}

/** Giá đổi vé theo từng hành khách (RebookFare) */
export interface RebookFare {
  /** Mã tham chiếu của hành khách */
  travelerId?: string;

  /** Loại hành khách: ADULT, CHILD, INFANT */
  travelerType?: TravelerType;

  /** Chi tiết giá đổi */
  changePrice?: ExchangePrice;
}

/** Phần chung của các response tính giá (BasePricingResponse). Chưa có tài liệu, bổ sung field khi có */
export interface BasePricingResponse {
  [key: string]: unknown;
}

/** Response PRICING_EXCHANGE, tính giá đổi booking đã xuất vé (PricingExchangeIssueBookingResponse) */
export interface PricingExchangeIssueBookingResponse extends BasePricingResponse {
  /** Danh sách giá đổi vé theo từng hành khách */
  fares?: RebookFare[];

  /** Khoá giá, truyền lại vào request EXCHANGE */
  pricingKey?: string;

  /** Mã tiền tệ (Ví dụ: "VND") */
  currency?: string;

  /** Tổng phí đổi của mọi hành khách = tổng fares[].changePrice.fee */
  fee?: number | string;
}

/** Response EXCHANGE (đổi vé thật): booking trước và sau khi đổi, cùng cấu trúc với Retrieve */
export interface ExchangeIssueBookingResponse {
  /** Booking trước khi đổi */
  oldBooking?: BookingRetrieveResponse;

  /** Booking sau khi đổi */
  newBooking?: BookingRetrieveResponse;
}
