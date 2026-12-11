import type { Contact } from './confirm-price.model';
import type {
  BookingFlightInfo,
  FlightTicket,
  RemarkInfo,
  SystemStatusEnum,
  TravelerInfo,
} from './flight-order.model';
import type { BookingStatus } from './enums';

/** Request lấy thông tin booking (BookingRetrieveRequest) */
export interface BookingRetrieveRequest {
  /** PNR lấy từ response của Create Order (Bắt buộc) */
  pnrNumber: string;

  /**
   * Dùng khi mất kết nối và Create Order không trả về pnrNumber:
   * dùng sessionKey để lấy lại booking (Không bắt buộc)
   */
  sessionKey?: string;

  /** Hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /** Dùng cho import booking (Không bắt buộc) */
  provider?: string;

  /** Mã đơn hàng (Không bắt buộc) */
  orderCode?: string;

  /** Ngày xuất vé của booking, chỉ dùng nội bộ (Không bắt buộc) */
  ticketingDate?: string;

  /** Nếu true, trả về mặt vé (ticket face) (Không bắt buộc) */
  showTicketFace?: boolean;
}

/**
 * Endorsement. Tài liệu mô tả index / endorsementContent bị chép nhầm từ ancillary
 * ("session key...", "List of ancillary offers"), xác nhận lại với BA
 */
export interface Endorsement {
  /** Số thứ tự */
  index?: string;

  /** Nội dung endorsement */
  endorsementContent?: string;
}

/** Osi (Other Service Information). Tài liệu dùng chung cấu trúc với Endorsement, xác nhận lại với BA */
export interface Osi {
  /** Số thứ tự */
  index?: string;

  /** Nội dung OSI */
  endorsementContent?: string;
}

/** Sk (SK element). Tài liệu dùng chung cấu trúc với Endorsement, xác nhận lại với BA */
export interface Sk {
  /** Số thứ tự */
  index?: string;

  /** Nội dung SK */
  endorsementContent?: string;
}

/** Response lấy thông tin booking (BookingRetrieveResponse) */
export interface BookingRetrieveResponse {
  /** Ngày giờ tạo booking (giống Booking) */
  bookingDate?: string;

  /** Hạn chót xuất vé theo quy định của hãng hàng không (giống Booking) */
  airlineLastTicketingDate?: string;

  /** Thời hạn chính xác mà mức giá hiện tại còn hiệu lực (giống Booking) */
  fareLastTicketingDate?: string;

  /** Hạn chót xuất vé của người đặt chỗ (booker) (giống Booking) */
  bookerLastTicketingDate?: string;

  /** Danh sách thông tin chuyến bay (FlightInfo) */
  flightInfo?: BookingFlightInfo[];

  /** Danh sách thông tin hành khách (TravelerInfo) */
  travelers?: TravelerInfo[];

  /** Danh sách thông tin liên hệ của booking */
  bookingContacts?: Contact[];

  /** Ngày giờ xuất vé (giống Booking) */
  ticketingDate?: string;

  /** Nguồn cung cấp (Ví dụ: "QH") */
  provider?: string;

  /** Mã đặt chỗ / PNR */
  pnrNumber?: string;

  /** Mã đơn hàng (giống Booking) */
  orderNumber?: string;

  /** Mã đặt chỗ phía hãng. Tài liệu ghi List string, model Booking ghi string */
  airlinePnrNumbers?: string[] | string;

  /** Trạng thái booking: HOLD, TICKETING, TICKETED, CANCEL, BOOK_ERROR */
  status?: BookingStatus;

  /** Mã hãng hàng không */
  airline?: string;

  /** Danh sách vé (giống Booking) */
  tickets?: FlightTicket[];

  /** Danh sách ghi chú (giống Booking) */
  remarkInfos?: RemarkInfo[];

  /** Danh sách OSI */
  osiList?: Osi[];

  /** Danh sách endorsement */
  endorsements?: Endorsement[];

  /** Mặt vé (giống Booking) */
  ticketFace?: string;

  /** Trạng thái hệ thống (SystemStatusEnum) */
  systemStatus?: SystemStatusEnum;

  /** Danh sách SK */
  skList?: Sk[];
}
