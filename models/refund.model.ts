import type { Traveler } from './confirm-price.model';
import type { BasePricingResponse } from './exchange-issue-booking.model';

/** Phần chung của các request hoàn vé */
export interface BaseRefundRequest {
  /** PNR của booking cần hoàn vé (Bắt buộc) */
  pnrNumber: string;

  /** Hãng hàng không của booking cần hoàn vé (Bắt buộc) */
  airline: string;

  /** Danh sách số vé cần hoàn, dùng khi refundAllTicket = false (Không bắt buộc) */
  listTicket?: string[];
}

/** Request PRICING_REFUND, tính giá hoàn vé (PricingRefundRequest) */
export interface PricingRefundRequest extends BaseRefundRequest {
  /** true: tính cho mọi vé trong PNR; false: chỉ tính các vé trong listTicket (Bắt buộc) */
  refundAllTicket: boolean;
}

/** Request REFUND, hoàn vé thật (SaveRefundRequest) */
export interface SaveRefundRequest extends BaseRefundRequest {
  /** Khoá giá nhận từ response PRICING_REFUND (Bắt buộc) */
  pricingKey: string;

  /** Cùng ý nghĩa với PricingRefundRequest, nhưng ở đây không bắt buộc */
  refundAllTicket?: boolean;
}

/** Số tiền kèm tiền tệ (PricingAmount) */
export interface PricingAmount {
  /** Số tiền (Bắt buộc) */
  amount: number;

  /** Mã tiền tệ (Ví dụ: "VND") */
  currency?: string;
}

/** Thông tin hoàn của một vé (RefundTicket) */
export interface RefundTicket {
  /** Số vé (Bắt buộc) */
  ticketNumber: string;

  /** Tiền vé được hoàn (Bắt buộc) */
  refundableAmount: PricingAmount;

  /** Thuế được hoàn (Bắt buộc) */
  refundableTax: PricingAmount;

  /** Phí hoặc tiền phạt khi hoàn vé */
  fee?: number;

  /** Mã tiền tệ (Ví dụ: "VND") */
  currency?: string;

  /** Hành khách của vé */
  travelerInfo?: Traveler;
}

/** Response PRICING_REFUND (PricingRefundResponse), gồm thêm phần chung của BasePricingResponse */
export interface PricingRefundResponse extends BasePricingResponse {
  /** PNR của booking */
  pnrNumber?: string;

  /**
   * Danh sách vé được tính giá hoàn. Tài liệu ghi tên field là "refundsTickets", API thực tế trả refundTickets
   */
  refundTickets?: RefundTicket[];

  /** Khoá giá, truyền lại vào request REFUND */
  pricingKey?: string;
}

/** Response REFUND, hoàn vé thật (SaveRefundResponse) */
export interface SaveRefundResponse {
  /** PNR của booking */
  pnrNumber?: string;

  /** Danh sách vé đã hoàn */
  refundTickets?: RefundTicket[];
}
