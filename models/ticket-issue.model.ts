import type { Traveler } from './confirm-price.model';
import type { ConfirmPrice, FlightTicket, SystemStatusEnum } from './flight-order.model';
import type { BookingStatus } from './enums';

/** Vé đã xuất của một PNR, lưu vào FlightContext cho các bước sau */
export interface IssuedBooking {
  pnrNumber: string;
  status?: string;
  ticketNumbers: string[];
}

/** Loại OSI: CORP, VVIP, CCIP */
export type OsiType = 'CORP' | 'VVIP' | 'CCIP' | (string & {});


/** Mã OSI gửi kèm khi xuất vé (OSIRequest) */
export interface OsiRequest {
  /** ID của OSI (Bắt buộc) */
  id: string;

  /** Loại OSI: CORP, VVIP, CCIP (Bắt buộc) */
  type: OsiType;

  /** Mã OSI (Bắt buộc) */
  osiCode: string;
}

/** Request xuất vé (TicketIssueRequest) */
export interface TicketIssueRequest {
  /** Mã đặt chỗ (Bắt buộc) */
  pnrNumber: string;

  /** Thông tin xác nhận giá (Bắt buộc) */
  confirmPrice: ConfirmPrice;

  /** Danh sách mã OSI, chỉ dùng cho provider Vietnam Airlines (Không bắt buộc) */
  osiCodes?: OsiRequest[];

  /** Mã người đặt chỗ (booker) do provider cấp (Không bắt buộc) */
  providerBookerId?: string;

  /** Mã đơn hàng của booking (Không bắt buộc) */
  orderNumber?: string;

  /** Mã hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /** Mã CA của booking (Không bắt buộc) */
  caCode?: string;
}

/** Response xuất vé (TicketIssueResponse) */
export interface TicketIssueResponse {
  /** Mã đặt chỗ (Ví dụ: "FJFN7R") */
  pnrNumber?: string;

  /** Trạng thái booking sau khi xuất vé, xem BOOKING_STATUSES (thành công: TICKET_ISSUED_STATUSES) */
  status?: BookingStatus;

  /** Danh sách hành khách */
  travelers?: Traveler[];

  /** Danh sách vé đã xuất */
  tickets?: FlightTicket[];

  /** Giá mới khi status = PRICE_CHANGED */
  newConfirmPrice?: number;

  /** Trạng thái hệ thống (SystemStatusEnum) */
  systemStatus?: SystemStatusEnum;
}
