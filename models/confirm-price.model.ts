import { Gender, NameTitle, TravelerType, TripType, AncillaryCategory, SplitBookingReason, SeatClass, DocumentType } from "./enums";
import type { PriceSnapshot } from "./price.model";
import type { AddOnSnapshot } from "./add-on.model";

/** Họ tên chi tiết (dùng cho cả hành khách và người liên hệ) */
export interface Name {
  title: NameTitle;   // Danh xưng, bắt buộc. Ví dụ: "Mr"
  firstName: string;  // Tên, bắt buộc. Ví dụ: "Vu"
  lastName: string;   // Họ, bắt buộc. Ví dụ: "Tuan"
}

/** Giấy tờ tùy thân của hành khách */
export interface IdentityDocument {
  documentType: DocumentType; // Loại giấy tờ, bắt buộc
  expiryDate: string;         // Ngày hết hạn, định dạng YYYY-MM-DD (tài liệu ghi YYYY-MM-YY, nhiều khả năng gõ nhầm)
  issuanceCountry: string;    // Nước cấp, bắt buộc. Ví dụ: "VN"
  documentNumber: string;     // Số giấy tờ, bắt buộc. Ví dụ: "079096322701" (tài liệu ghi `number`, API nhận `documentNumber`)
}

/** Số điện thoại người liên hệ */
export interface Phone {
  number: string; // Số điện thoại, bắt buộc
}

/** Thông tin liên hệ của người đặt vé */
export interface Contact {
  addresseeName: Name;    // Họ tên người liên hệ, bắt buộc
  phones: Phone[];        // Danh sách số điện thoại, bắt buộc
  emailAddress: string;   // Email người liên hệ, bắt buộc
}

/** Thông tin hành khách */
export interface Traveler {
  id: string;                    // ID hành khách trong danh sách, bắt buộc. Ví dụ: "1". Các request ancillary/seat tham chiếu qua field này
  dateOfBirth: string;           // Ngày sinh, bắt buộc, định dạng YYYY-MM-DD. Phải khớp với travelerType
  travelerType: TravelerType;    // Loại hành khách, bắt buộc
  gender: Gender;                // Giới tính, bắt buộc
  name: Name;                    // Họ tên chi tiết, bắt buộc
  documents: IdentityDocument[]; // Danh sách giấy tờ (hộ chiếu, CCCD...), bắt buộc
  contactEmail?: string;         // Email liên hệ của hành khách
  contactPhone?: string;         // SĐT liên hệ của hành khách
  membershipInfos?: unknown[];   // Thẻ hội viên của hành khách. Chỉ gửi (mảng rỗng) với MEMBERSHIP_INFO_PROVIDERS (1G, FLYONE), ở Confirm price và Create booking
}

/** Yêu cầu mua dịch vụ phụ trợ (hành lý, suất ăn...) */
export interface AncillaryOfferRequest {
  ancillarySessionKey: string;   // SessionKey lấy từ response của API Ancillary Offer, bắt buộc
  id: string;                    // ID của ancillary trong danh sách, bắt buộc
  category: AncillaryCategory;   // Nhóm dịch vụ, bắt buộc
  travelerId: string;            // ID hành khách mua dịch vụ (phải tồn tại trong travelers), bắt buộc
  itineraryId: string;           // ID hành trình áp dụng dịch vụ, bắt buộc
  quantity?: number;             // Số lượng, không bắt buộc
}

/** Yêu cầu chọn ghế ngồi */
export interface SeatOfferRequest {
  seatSessionKey: string;  // SessionKey lấy từ response của API Seat Offer, bắt buộc
  rowNumber: number;       // Số hàng ghế, bắt buộc. Ví dụ: 12
  columnId: string;        // Ký hiệu cột ghế, bắt buộc. Ví dụ: "A"
  travelerId: string;      // ID hành khách ngồi ghế này (phải tồn tại trong travelers), bắt buộc
  itineraryId: string;     // ID hành trình, bắt buộc
  segmentId: string;       // ID chặng bay, bắt buộc
}

/** Chuyến bay được chọn để xác nhận giá */
export interface FlightOfferRequest {
  flightOfferId: string;   // FlightOfferId đã chọn, lấy từ response của API FlightSearch, bắt buộc. Ví dụ: "1"
  sessionKey: string;      // SessionKey đã chọn, lấy từ response của API FlightSearch, bắt buộc
  fareOptionId: string;    // FareOptionId (hạng giá) đã chọn, lấy từ response của API FlightSearch, bắt buộc
  ancillaryOfferRequests?: AncillaryOfferRequest[]; // Danh sách dịch vụ phụ trợ muốn mua, không bắt buộc
  seatOfferRequests?: SeatOfferRequest[];           // Danh sách ghế muốn chọn, không bắt buộc
}

export interface ConfirmPriceRequest {
  flightOfferRequests: FlightOfferRequest[]; // Danh sách chuyến bay được chọn, bắt buộc
  travelers: Traveler[];                     // Danh sách hành khách, bắt buộc
  contact: Contact;                          // Thông tin người đặt vé, bắt buộc

  /**
   * Gia hạn thời gian sống (TTL) của session, không bắt buộc.
   * Lưu ý: chỉ được dùng 1 lần / sessionKey.
   * Chỉ nên dùng khi khách đã chọn chuyến và bắt đầu điền thông tin hành khách.
   */
  extendSessionTtl?: boolean;

  /** Tách chuyến khứ hồi thành 2 chuyến một chiều (oneway), không bắt buộc */
  splitFlight?: boolean;
  issueTicket?: boolean;
  showTicketFace?: boolean;
}

/** Thông tin chi tiết giá (dùng chung cho Fare, Seat, Ancillary) */
export interface Price {
  currency?: string;
  total?: number;
  base?: number;
  /** Thuế: model ghi number, response trả mảng { code, amount }. Booking đã đổi vé có phí đổi ở code PENALTY_TAX_CODE */
  taxes?: number | { code?: string | null; amount?: number }[];
  /** Phí dịch vụ của Enviet (fare: total = base + taxes + serviceFee - commission - discount) */
  serviceFee?: number;
  /** Hoa hồng của Enviet (trừ vào total của fare) */
  commission?: number;
  /** Số tiền giảm khi áp mã khuyến mãi (trừ vào total của fare) */
  discount?: number;
  [key: string]: unknown;
}

/** Thông tin hành trình bay (Itinerary) */
export interface Itinerary {
  id?: string;
  duration?: string;
  segments?: Record<string, unknown>[];
  [key: string]: unknown;
}

/** Chi tiết giá vé theo từng chặng bay (Segment) */
export interface FareDetailsBySegment {
  itineraryId?: string;
  segmentId?: string;
  cabin?: string;
  /** Mã fare basis, ví dụ "T1DLX" */
  fareBasis?: string;
  /** Mã hạng đặt chỗ, ví dụ "T" */
  fareClassCode?: string;
  /** Tên nhóm vé, ví dụ "Deluxe" */
  fareClass?: string;
  [key: string]: unknown;
}

/** Response trả về của API Quotation */
export interface QuotationResponse {
  /** Mã định danh lỗi (Ví dụ: 430) */
  errorCode?: number;

  /** Mô tả ngắn gọn cho mã lỗi (Ví dụ: "searchKeyNotFound") */
  errorKey?: string;

  /** Mã sessionKey lấy từ request quotation */
  sessionKey?: string;

  /** Thông báo tóm tắt nội dung lỗi */
  message?: string;

  /** Thông tin chi tiết chuyến bay và giá */
  flightInfo?: FlightInfo;

  /**
   * Lý do tách booking thành hai PNR.
   * Nếu có giá trị, booking sẽ bị tách và có thể dẫn đến giá vé cao hơn.
   */
  splitBookingReason?: SplitBookingReason;
}

/** Thông tin chuyến bay trong QuotationResponse */
export interface FlightInfo {
  /** Loại hành trình: ONE_WAY, RETURN, MULTI_CITY */
  tripType?: TripType;

  /** Danh sách các chặng hành trình bay */
  itineraries?: Itinerary[];

  /** Đơn vị tiền tệ của giá vé */
  currency?: string;

  /** Tổng giá của đề xuất chuyến bay (flight offer) */
  totalPrice?: number;

  /** Danh sách mã hãng hàng không xuất vé hợp lệ (Ví dụ: ["VN"]) */
  validatingAirlineCodes?: string[];

  /** Mã hãng hàng không được chọn để áp dụng điều kiện giá vé và xuất vé */
  selectedValidatingAirlineCode?: string;

  /** Nếu true, đây là giá vé ưu đãi dành riêng cho Én Việt (Enviet) */
  privateFare?: boolean;

  /** Danh sách tùy chọn giá vé theo từng hành khách */
  fares?: Fare[];

  /** Hạng ghế: ECONOMY, PREMIUM_ECONOMY, BUSINESS, FIRST */
  seatClass?: SeatClass;

  /** Danh sách ghế ngồi (Seat) */
  seats?: Seat[];

  /** Danh sách dịch vụ bổ trợ (Ancillary) */
  ancillaries?: Ancillary[];

  /** Đánh dấu vé thuộc kênh NDC hay không */
  isNdc?: boolean;
}

/** Thông tin giá vé của từng hành khách */
export interface Fare {
  /** Mã tham chiếu của hành khách */
  travelerId?: string;

  /** Loại hành khách: ADULT, CHILD, INFANT */
  travelerType?: TravelerType;

  /** Thông tin chi tiết về giá */
  price?: Price;

  /** Thông tin chi tiết giá vé theo từng chặng bay */
  fareDetailsBySegment?: FareDetailsBySegment | FareDetailsBySegment[];
}

/** Thông tin ghế ngồi */
export interface Seat {
  /** Tổng giá của ghế ngồi */
  price?: Price;

  /** Tên/số ghế (Ví dụ: "12A") */
  name?: string;

  /** Số hàng ghế (Ví dụ: 12) */
  rowNumber?: number;

  /** Mã cột ghế (Ví dụ: "A") */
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
}

/** Thông tin dịch vụ bổ trợ (hành lý, suất ăn, chọn chỗ...) */
export interface Ancillary {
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
}

export interface ConfirmedQuotation {
  quotationIndex: number;   // 1-based
  sessionKey?: string;      // flightItem.sessionKey (current_flightSessionKey của Postman)
  totalPrice: number;       // flightInfo.totalPrice
  /** Giá của quotation (specs/price-match.md), để đối chiếu với Search và Create booking */
  price: PriceSnapshot;
  /** Ghế và dịch vụ của quotation, để đối chiếu với Create booking (specs/flows/booking.md 5.7a) */
  addOns: AddOnSnapshot;
  currency?: string;
}
