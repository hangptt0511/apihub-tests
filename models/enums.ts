/** Loại hành trình */
export type TripType = 'ONE_WAY' | 'RETURN' | 'MULTI_CITY' | (string & {});

/** Loại hành khách: ADULT (>=12 tuổi), CHILD (>2 và <12 tuổi), INFANT (<2 tuổi) */
export enum TravelerType {
    ADULT = 'ADULT',
    CHILD = 'CHILD',
    INFANT = 'INFANT'
}

/** Giới tính hành khách */
export enum Gender {
    MALE = 'MALE',
    FEMALE = 'FEMALE'
}

/**
 * Danh xưng:
 * - Mr: nam trưởng thành
 * - Mrs: nữ đã kết hôn
 * - Miss: nữ (bất kỳ)
 * - Mstr: bé trai (child/infant)
 */
export enum NameTitle {
    MR = 'Mr',
    MRS = 'Mrs',
    MISS = 'Miss',
    MSTR = 'Mstr'
}

/** Loại giấy tờ: hộ chiếu hoặc CCCD/CMND */
export type DocumentType = 'PASSPORT' | 'IDENTITY_CARD';

/** Nhóm dịch vụ phụ trợ (ancillary) */
export type AncillaryCategory =
    | 'BAGGAGE'        // Hành lý ký gửi
    | 'MEAL'           // Suất ăn
    | 'CABIN_BAGGAGE'  // Hành lý xách tay
    | 'LOUNGE'         // Phòng chờ
    | 'PRIO'           // Ưu tiên (làm thủ tục, lên máy bay...)
    | 'OTHER';         // Khác

/**
 * Nhóm dịch vụ so giữa các bước (Confirm price → Create booking → Retrieve): chỉ hành lý ký gửi, suất ăn.
 * Nhóm khác hãng có thể tặng thêm tuỳ fare (ví dụ OTHER "Bag 20kgs", "Special Change" giá 0) nên không so.
 */
export const MATCHED_ANCILLARY_CATEGORIES: readonly AncillaryCategory[] = ['BAGGAGE', 'MEAL'];

/** Lý do tách booking thành 2 PNR */
export type SplitBookingReason = 'UNCOMBINABLE_FARES' | (string & {});

/** Trạng thái đặt chỗ (Booking status). Một nguồn: thêm/bớt giá trị chỉ sửa mảng này */
export const BOOKING_STATUSES = ['HOLD', 'TICKETING', 'TICKETED', 'CANCEL', 'BOOK_ERROR'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number] | (string & {});

/**
 * Mã lỗi bọc ngoài: `error.code` là mã chung, lỗi thật của từng booking nằm trong `error.data.reasons[].code`
 * (Create booking 422 khi một phần hoặc tất cả booking trong order không thành công)
 */
export const WRAPPER_ERROR_CODES = ['FLIGHT_BOOKING_SomeBookingNotSuccess'] as const;

/**
 * Cách đổi dữ liệu khi retry booking flow:
 * - RESEARCH: search lại, giữ ngày và cách chọn offer (chỉ cần sessionKey mới)
 * - CHANGE_OFFER: search lại, bỏ chuyến đã thất bại, hết ứng viên thì dời ngày
 * Thứ tự trong mảng là thứ tự tăng dần độ mạnh: nhiều lỗi khác action thì lấy action đứng sau
 */
export const RETRY_ACTIONS = ['RESEARCH', 'CHANGE_OFFER'] as const;
export type RetryAction = (typeof RETRY_ACTIONS)[number];

/**
 * Mã retry do flow tự đặt khi thiếu dữ liệu (không phải mã lỗi của API), in trong log retry (specs/flows/booking.md mục 10.5).
 * NO_OFFER: Search không có chuyến; EMPTY_SEAT_MAP: Seat trả sơ đồ rỗng; NOT_ENOUGH_SEATS: không đủ ghế trống;
 * NO_INFANT_SEAT: đủ ghế trống nhưng thiếu ghế IIF cho người lớn có em bé đi kèm (INFANT_SEAT_AIRLINES);
 * EMPTY_ANCILLARIES: Ancillary có ancillarySessionKey nhưng ancillaryOffers rỗng.
 */
export const DATA_RETRY_CODES = ['NO_OFFER', 'EMPTY_SEAT_MAP', 'NOT_ENOUGH_SEATS', 'NO_INFANT_SEAT', 'EMPTY_ANCILLARIES'] as const;
export type DataRetryCode = (typeof DATA_RETRY_CODES)[number];

/** Status booking sau khi xuất vé thành công (Ticket issue trả status thuộc BOOKING_STATUSES): đã xuất hoặc đang xuất */
export const TICKET_ISSUED_STATUSES: readonly BookingStatus[] = ['TICKETED', 'TICKETING'];

/** Trạng thái booking sau khi huỷ thành công (một giá trị của BOOKING_STATUSES), dùng cho Cancel và Retrieve sau Cancel */
export const CANCELLED_STATUS: BookingStatus = 'CANCEL';

/** Trạng thái booking sau khi hoàn vé theo listTicket, khác nhau theo hãng; hoàn một phần hay hết vé đều như nhau */
export const REFUNDED_STATUS_BY_AIRLINE: Readonly<Record<string, BookingStatus>> = { VN: 'TICKETED', '9G': 'HOLD' };

/** Trạng thái booking sau khi hoàn vé theo listTicket với hãng không có trong REFUNDED_STATUS_BY_AIRLINE */
export const REFUNDED_BOOKING_STATUS: BookingStatus = 'HOLD';

/** systemStatus của booking sau khi hoàn hết vé FLIGHT theo listTicket (VN, 9G). Còn vé chưa hoàn thì systemStatus giống status (REFUNDED_STATUS_BY_AIRLINE) */
export const FULLY_REFUNDED_SYSTEM_STATUS = 'REFUNDED';

/** ticketType của vé được phép void (một giá trị của TicketType) */
export const VOIDABLE_TICKET_TYPE: TicketType = 'OPEN';

/** ticketType của vé gửi sang kế toán sau khi đổi vé: chỉ vé còn hiệu lực, vé cũ (EXCH...) không gửi */
export const ACCOUNTING_TICKET_TYPE: TicketType = 'OPEN';

/** Hãng chỉ cho void tất cả vé của booking, void một phần bị từ chối */
export const FULL_VOID_AIRLINES: readonly string[] = ['9G'];

/** ticketType của vé đã void (một giá trị của TicketType) */
export const VOIDED_TICKET_TYPE: TicketType = 'VOID';

/** Trạng thái booking sau khi void tất cả vé mà không huỷ PNR */
export const FULLY_VOIDED_STATUS: BookingStatus = 'TICKETED';

/** systemStatus của booking sau khi void tất cả vé mà không huỷ PNR */
export const FULLY_VOIDED_SYSTEM_STATUS = 'VOIDED';

/** Code của phí đổi vé trong price.taxes của booking đã đổi vé */
export const PENALTY_TAX_CODE = 'PENALTY';

/** Hãng xuất vé riêng cho từng hành khách, từng ghế và từng dịch vụ bổ trợ: số vé = travelers + seats + ancillaries */
export const TICKET_PER_SERVICE_AIRLINES: readonly string[] = ['VN', '9G'];

/** Hãng kiểm tickets ở Retrieve sau Ticket issue (có vé, đủ mọi số vé của Ticket issue). Hãng khác chỉ kiểm status */
export const RETRIEVE_TICKET_CHECK_AIRLINES: readonly string[] = ['VN', '9G'];

/** Provider cần field membershipInfos ở từng hành khách trong request Confirm price và Create booking */
export const MEMBERSHIP_INFO_PROVIDERS: readonly string[] = ['1G', 'FLYONE'];

/** Provider bắt buộc documents (IdentityDocument) cho mọi hành khách ở Confirm price và Create booking (specs/flows/booking.md mục 3) */
export const IDENTITY_DOCUMENT_PROVIDERS: readonly string[] = ['FLYONE'];

/**
 * Hãng chỉ đổi vé theo cả itinerary, không cho chọn riêng segment:
 * cancelSegments phải gồm mọi segment của itinerary cũ. Hãng khác đổi từng segment
 * (exchangeSegments của mọi hãng gồm mọi segment của itinerary mới)
 */
export const ITINERARY_EXCHANGE_AIRLINES: readonly string[] = ['VJ'];

/** Phạm vi đổi vé: cả itinerary cuối, hoặc riêng segment cuối của booking */
export type ExchangeScope = 'itinerary' | 'segment';

/** Loại vé: OPEN, EMD, EXCH (đổi), VOID (huỷ), RFND (hoàn) */
export type TicketType = 'OPEN' | 'EMD' | 'EXCH' | 'VOID' | 'RFND' | (string & {});

/** serviceType của vé dịch vụ; vé chuyến bay là các giá trị còn lại */
export const TICKET_SERVICE_TYPE = { SEAT: 'SEAT', ANCILLARY: 'ANCILLARY' } as const;

/** serviceType của vé chuyến bay trong response Retrieve */
export const FLIGHT_TICKET_SERVICE_TYPE = 'FLIGHT';

/** ticketType của vé sau khi hoàn thành công */
export const REFUNDED_TICKET_TYPE: TicketType = 'RFND';

/** ticketType của vé chuyến bay cũ sau khi đổi vé thành công */
export const EXCHANGED_TICKET_TYPE: TicketType = 'EXCH';

/**
 * Provider mà hãng khai thác và hành lý ký gửi ở Confirm price lệch Search chỉ cảnh báo trong log, không đánh fail
 * (chưa chắc là lỗi). Provider / hãng khác vẫn fail. Lệch giá thì mọi hãng đều chỉ cảnh báo (validatePricesMatchSearch).
 */
export const CONFIRM_MISMATCH_WARN_PROVIDERS: readonly string[] = ['1G'];

/** Dịch vụ thêm của offer mà provider hỗ trợ tuỳ hãng (bảng flight_feature_restrictions): SEAT = ghế, ANCILLARY = hành lý / suất ăn */
export const OFFER_FEATURES = ['SEAT', 'ANCILLARY'] as const;
export type OfferFeature = (typeof OFFER_FEATURES)[number];

/** Provider bắt buộc hoàn tất cả vé của booking (refundAllTicket = true), không hoàn từng vé. Hoàn xong booking có status CANCELLED_STATUS */
export const FULL_REFUND_PROVIDERS: readonly string[] = ['1G'];

/** airline của booking (Retrieve) sau khi hoàn tất cả vé: không còn hãng */
export const FULLY_REFUNDED_AIRLINE = 'UNKNOWN';

/** Loại vé liên quan: ORGN (gốc), EXCH (đổi/xuất lại), RFND (hoàn) */
export type TicketRelatedType = 'ORGN' | 'EXCH' | 'RFND' | (string & {});

/** Hạng ghế */
export enum SeatClass {
    ECONOMY = 'Economy',
    PREMIUM = 'Premium',
    Y = 'Y',
    BUSINESS = 'Business'
}

/** Loại hành khách đặc biệt */
export enum SpecialTravelerTypeCode {
    STU = 'STU', // international student
    LBR = 'LBR', // labor
    NTL = 'NTL', // national
    EMI = 'EMI', // emigrant
    SEA = 'SEA', // seaman
    ITX = 'ITX', // individual inclusive tour
}

/** Hạng ghế */
export enum Cabin {
    ECONOMY = 'ECONOMY',
    PREMIUM_ECONOMY = 'PREMIUM_ECONOMY',
    BUSINESS = 'BUSINESS',
    FIRST = 'FIRST',
    ALL = 'ALL',
    PREMIUM = 'PREMIUM',
    Economy = 'Economy',
}

/**
 * Loại ghế ngồi:
 * - EE: Emergency Exit (Lối thoát hiểm)
 * - LR: Limited Recline (Độ ngả ghế hạn chế)
 * - BB: Bulkhead Back (Hàng ghế sau vách ngăn)
 * - BF: Bulkhead Front (Hàng ghế trước vách ngăn)
 * - OW: Over wing (Trên cánh máy bay)
 * - NE: Near Engine (Gần động cơ)
 * - WI: Window (Cửa sổ)
 * - NO: Normal (Ghế thường)
 * - IIF: Include Infant Seat (Có hỗ trợ ghế/đai cho em bé)
 * - AS / null: Aisle (Lối đi)
 */
export const SEAT_TYPES = ['EE', 'LR', 'BB', 'BF', 'OW', 'NE', 'WI', 'NO', 'IIF', 'AS'] as const;
export type SeatType = (typeof SEAT_TYPES)[number] | (string & {});

/** Loại ghế bắt buộc cho người lớn có em bé đi kèm (ở hãng thuộc INFANT_SEAT_AIRLINES) */
export const INFANT_SEAT_TYPE: SeatType = 'IIF';

/** Hãng yêu cầu người lớn có em bé đi kèm chọn ghế INFANT_SEAT_TYPE */
export const INFANT_SEAT_AIRLINES: readonly string[] = ['VN', '9G'];

/**
 * Trạng thái ghế ngồi:
 * - O / null: Ghế không khả dụng (đã đặt / bị khóa)
 * - F: Ghế khả dụng (có thể chọn)
 */
export const SEAT_STATUS_CODES = ['O', 'F'] as const;
export type SeatStatusCode = (typeof SEAT_STATUS_CODES)[number] | (string & {});

/** Cách tính hoa hồng của hãng bay */
export enum CalculationType {
    FIXED = 'FIXED',
    PERCENTAGE = 'PERCENTAGE',
}

/** Trạng thái dịch vụ đi kèm */
export enum AncillaryInclusion {
    CHARGEABLE = 'CHARGEABLE',
    INCLUDED = 'INCLUDED',
    NOT_OFFERED = 'NOT_OFFERED',
    INCLUDE_CARRY_ON_BAGGAGE = 'INCLUDE_CARRY_ON_BAGGAGE',
    INCLUDE_CHECKED_BAGGAGE = 'INCLUDE_CHECKED_BAGGAGE',
    CONDITIONAL = 'CONDITIONAL'
}