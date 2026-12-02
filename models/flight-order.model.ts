import type {
  Contact,
  FareDetailsBySegment,
  Itinerary,
  Price,
  Traveler,
  FlightOfferRequest
} from './confirm-price.model';
import { TravelerType, TripType, SeatClass, AncillaryCategory, BookingStatus } from './enums';

/**
 * Thông tin xác nhận giá để kiểm tra xem giá có thay đổi hay không
 */
export interface ConfirmPrice {
  /**
   * Tổng giá trị đơn hàng (Bắt buộc), bao gồm toàn bộ giá vé (fares),
   * dịch vụ bổ trợ (ancillary) và giá ghế ngồi (seat).
   * Ví dụ: 4230000.0
   */
  totalAmount: number;

  /**
   * Mã tiền tệ (Bắt buộc).
   * Ví dụ: "VND"
   */
  currency: string;
}

/** Request tạo đơn đặt chỗ chuyến bay (Flight Order) */
export interface FlightOrderRequest {
  /** Danh sách các yêu cầu flight offer (Bắt buộc) */
  flightOfferRequests: FlightOfferRequest[];

  /** Thông tin xác nhận giá dùng để kiểm tra giá có thay đổi không (Bắt buộc) */
  confirmPrice: ConfirmPrice;

  /** Danh sách hành khách trong chuyến đi (Bắt buộc) */
  travelers: Traveler[];

  /** Thông tin liên hệ chi tiết của người tạo booking (Bắt buộc) */
  contact: Contact;

  /** Nếu true, vé sẽ được xuất ngay khi tạo order (Không bắt buộc) */
  issueTicket?: boolean;

  /** Nếu true, hiển thị mặt vé (ticket face) (Không bắt buộc) */
  showTicketFace?: boolean;

  /** Gia hạn thời gian sống (TTL) của session (Không bắt buộc) */
  extendSessionTtl?: boolean;

  /** Tách chuyến bay khứ hồi (return) thành 2 chiều một chặng (one-way) (Không bắt buộc) */
  splitFlight?: boolean;
}

/** Trạng thái hệ thống (SystemStatusEnum) */
export type SystemStatusEnum = string;

/** Thông tin vé xuất (FlightTicket) */
export interface FlightTicket {
  [key: string]: unknown;
}

/** Thông tin ghi chú (RemarkInfo) */
export interface RemarkInfo {
  [key: string]: unknown;
}

/** Thông tin giá vé của từng hành khách trong Booking */
export interface BookingFare {
  /** Mã tham chiếu của hành khách */
  travelerId?: string;

  /** Loại hành khách: ADULT, CHILD, INFANT */
  travelerType?: TravelerType;

  /** Thông tin chi tiết giá */
  price?: Price;

  /** Chi tiết giá vé theo từng chặng bay (segment) */
  fareDetailsBySegment?: FareDetailsBySegment | FareDetailsBySegment[];
}

/** Thông tin ghế ngồi trong Booking */
export interface BookingSeat {
  /** Tổng giá của ghế ngồi */
  price?: Price;

  /** Tên/số ghế (Ví dụ: "12A") */
  name?: string;

  /** Số hàng ghế (Ví dụ: 12) */
  rowNumber?: number;

  /** Mã cột ghế trong hàng (Ví dụ: "A") */
  columnId?: string;

  /** Tên khoang hành khách chứa ghế (Ví dụ: "Y") */
  cabinName?: string;

  /** Mô tả chi tiết về ghế */
  description?: string;

  /** Mã định danh hành trình (itinerary) gắn với ghế (Ví dụ: "1") */
  itineraryId?: string;

  /** Mã định danh chặng bay (segment) gắn với ghế (Ví dụ: "1") */
  segmentId?: string;

  /** Mã định danh hành khách (traveler) gắn với ghế (Ví dụ: "1") */
  travelerId?: string;

  /**
   * Số vé gắn với ghế (Ví dụ: "7384200003869").
   * Với một số hãng/provider như VN và QH, số vé sẽ được gán cho ghế sau khi xuất vé (ticketing).
   */
  ticketNumber?: string;
}

/** Thông tin dịch vụ bổ trợ (Ancillary) trong Booking */
export interface BookingAncillary {
  /** Tổng giá của dịch vụ bổ trợ */
  price?: Price;

  /** Tên dịch vụ bổ trợ (Ví dụ: "Rice") */
  name?: string;

  /**
   * Phân loại dịch vụ bổ trợ:
   * MEAL, BAGGAGE, SEAT, CABIN_BAGGAGE, LOUNGE, PRIO, hoặc OTHER
   */
  category?: AncillaryCategory;

  /** Mã định danh hành trình (itinerary) gắn với dịch vụ (Ví dụ: "1") */
  itineraryId?: string;

  /** Mã định danh chặng bay (segment) gắn với dịch vụ (Ví dụ: "1") */
  segmentId?: string;

  /** Mã định danh hành khách (traveler) gắn với dịch vụ (Ví dụ: "1") */
  travelerId?: string;

  /**
   * Số vé gắn với dịch vụ bổ trợ (Ví dụ: "7384200003439").
   * Với một số hãng/provider như VN và QH, số vé sẽ được gán sau khi xuất vé (ticketing).
   */
  ticketNumber?: string;

  /** Số lượng item */
  quantity?: string | number;

  /** Đơn vị đo lường (Ví dụ: "kg") */
  unitOfMeasure?: string;

  /** Khối lượng áp dụng */
  weight?: string | number;

  /** Số kiện bao gồm trong dịch vụ bổ trợ (Ví dụ: "1") */
  piece?: string | number;

  /** Thông tin mô tả tự do bổ sung về dịch vụ */
  freeText?: string;
}

/** Thông tin hành khách trong Booking (kế thừa/mở rộng từ Traveler) */
export interface TravelerInfo extends Traveler {
  /** ID hành khách người lớn đi kèm (dùng khi hành khách là trẻ sơ sinh / infant) */
  associatedAdultId?: string;

  /**
   * Số vé của hãng hàng không; nếu không có thì giá trị là null.
   * Các hãng có xuất số vé: VN, QH...
   */
  ticketNo?: string | null;
}

/** Thông tin chuyến bay trong Booking */
export interface BookingFlightInfo {
  /** Loại hành trình: ONE_WAY, RETURN, MULTI_CITY */
  triptype?: TripType;

  /** Danh sách các hành trình bay (itineraries) */
  itineraries?: Itinerary[];

  /** Đơn vị tiền tệ của giá vé */
  currency?: string;

  /** Tổng giá của flight offer */
  totalPrice?: number;

  /** Danh sách mã hãng hàng không xuất vé hợp lệ (Ví dụ: ["VN"]) */
  validatingAirlineCodes?: string[];

  /** Mã hãng hàng không được chọn để áp dụng điều kiện giá và xuất vé */
  selectedValidatingAirlineCode?: string;

  /** Nguồn cung cấp dữ liệu flight offer */
  provider?: string;

  /** Nếu true, đây là giá vé ưu đãi riêng cho Én Việt */
  privateFare?: boolean;

  /** Danh sách tùy chọn giá vé theo từng hành khách */
  fares?: BookingFare[];

  /** Hạng ghế: ECONOMY, PREMIUM_ECONOMY, BUSINESS, FIRST */
  seatClass?: SeatClass;

  /** Danh sách ghế ngồi */
  seats?: BookingSeat[];

  /** Danh sách dịch vụ bổ trợ */
  ancillaries?: BookingAncillary[];

  /** Đánh dấu có phải vé NDC hay không */
  isNdc?: boolean;

  /** Số dư tín dụng (credit) còn lại có thể sử dụng sau khi hoàn/đổi */
  availableCredit?: number | string;
}

// ==========================================
// MAIN MODELS
// ==========================================

/** Thông tin chi tiết một booking được tạo thành công */
export interface Booking {
  /** Mã đặt chỗ / PNR (Ví dụ: "BRGX99") */
  pnrNumber?: string;

  /** Mã đặt chỗ phía hãng hàng không (airline PNR numbers) */
  airlinePnrNumbers?: string;

  /**
   * Trạng thái booking:
   * HOLD, TICKETING, TICKETED, CANCEL, BOOK_ERROR
   */
  status?: BookingStatus;

  /**
   * Ngày giờ tạo booking.
   * Định dạng: yyyy-MM-ddTHH:mm:ss, múi giờ "Asia/Ho_Chi_Minh" (Ví dụ: "2025-01-17T05:41:00")
   */
  bookingDate?: string;

  /** Hạn chót xuất vé theo quy định của hãng hàng không */
  airlineLastTicketingDate?: string;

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

  /** Thời hạn chính xác mà mức giá hiện tại còn hiệu lực */
  fareLastTicketingDate?: string;

  /**
   * Nguồn cung cấp dữ liệu flight offer (Ví dụ: Amadeus, Vietnam Airlines, Flyone...)
   */
  provider?: string;

  /** Danh sách vé (FlightTicket) */
  tickets?: FlightTicket[];

  /** Danh sách ghi chú (RemarkInfo) */
  remarkInfos?: RemarkInfo[];

  /** Thông tin/nội dung mặt vé (ticket face) */
  ticketFace?: string;

  /** Trạng thái hệ thống (SystemStatusEnum) */
  systemStatus?: SystemStatusEnum;

  /** Mã hãng hàng không */
  airline?: string;
}

/** Dữ liệu booking thành công */
export interface SuccessBooking {
  /** Danh sách các booking đã được tạo */
  bookings?: Booking[];

  /** Mã đơn hàng (order number) định danh cho đơn đặt chỗ */
  orderNumber?: string;
}
export interface CreatedBooking {
    bookingIndex: number;   // 1-based
    pnrNumber: string;
    totalPrice: number;     // bookings[i].flightInfo.totalPrice
    status?: string;
    airline?: string;
}