import type { Contact } from './confirm-price.model';
import type {
  BookingFlightInfo,
  FlightTicket,
  SystemStatusEnum,
  TravelerInfo,
} from './flight-order.model';

/** Trạng thái booking sau khi huỷ */
export type BookingCancellationStatus = 'CANCEL' | (string & {});

/** Request huỷ booking (BookingCancellationRequest) */
export interface BookingCancellationRequest {
  /** PNR của booking cần huỷ (Bắt buộc) */
  pnrNumber: string;

  /** Hãng hàng không của booking cần huỷ (Bắt buộc) */
  airline: string;
}

/** Response huỷ booking (BookingCancellationResponse) */
export interface BookingCancellationResponse {
  /** PNR của booking được yêu cầu huỷ (Ví dụ: "69MEF3") */
  pnrNumber?: string;

  /** Trạng thái booking: CANCEL */
  status?: BookingCancellationStatus;

  /** Ngày giờ tạo booking */
  bookingDate?: string;

  /** Hạn chót xuất vé theo quy định của hãng hàng không */
  airlineLastTicketingDate?: string;

  /** Thời hạn chính xác mà mức giá hiện tại còn hiệu lực */
  fareLastTicketingDate?: string;

  /** Hạn chót xuất vé của người đặt chỗ (booker) */
  bookerLastTicketingDate?: string;

  /** Danh sách thông tin chuyến bay (FlightInfo) */
  flightInfo?: BookingFlightInfo[];

  /** Danh sách thông tin hành khách (TravelerInfo) */
  travelers?: TravelerInfo[];

  /** Danh sách thông tin liên hệ của booking */
  bookingContacts?: Contact[];

  /** Ngày giờ xuất vé */
  ticketingDate?: string;

  /** Nguồn cung cấp (Ví dụ: "VN") */
  provider?: string;

  /** Danh sách vé sau khi xuất */
  tickets?: FlightTicket[];

  /** Trạng thái hệ thống (SystemStatusEnum) */
  systemStatus?: SystemStatusEnum;
}
