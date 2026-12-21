import type { BasePricingResponse } from './exchange-issue-booking.model';
import type { BookingFlightInfo, SuccessBooking } from './flight-order.model';

/** Giá trị của isOldPnr: API nhận chuỗi, không phải boolean */
export const IS_OLD_PNR_VALUES = ['true', 'false'] as const;
export type IsOldPnr = (typeof IS_OLD_PNR_VALUES)[number];

/** Request PRICING_REBOOK, tính giá đặt lại booking (PricingRebookRequest) */
export interface PricingRebookRequest {
  /** PNR của booking cần đặt lại (Bắt buộc) */
  pnrNumber: string;

  /** Mã hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /**
   * Booking có dùng PNR cũ hay không (Bắt buộc).
   * "true": đặt lại trên PNR cũ; "false": không dùng PNR cũ
   */
  isOldPnr: IsOldPnr;
}

/** Request REBOOK, đặt lại booking thật (RebookRequest): mọi field của PricingRebookRequest + pricingKey */
export interface RebookRequest extends PricingRebookRequest {
  /** Khoá giá nhận từ response PRICING_REBOOK (Bắt buộc) */
  pricingKey: string;
}

/** Response PRICING_REBOOK (PricingRebookResponse), gồm thêm phần chung của BasePricingResponse */
export interface PricingRebookResponse extends BasePricingResponse {
  /** Thông tin chuyến bay và giá, cùng ý nghĩa FlightInfo của Booking (Bắt buộc) */
  flightInfo: BookingFlightInfo;

  /** Khoá giá, truyền lại vào request REBOOK. Tài liệu không ghi trong response, nằm ở BasePricingResponse */
  pricingKey?: string;
}

/** Response REBOOK (RebookResponse): mọi field của FlightBookingResponse, cùng cấu trúc với Create booking */
export type RebookResponse = SuccessBooking;
