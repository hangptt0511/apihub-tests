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
 * Mã retry do flow tự đặt khi thiếu dữ liệu (không phải mã lỗi của API), in trong log retry (specs/booking-retry.md mục 6).
 * NO_OFFER: Search không có chuyến; EMPTY_SEAT_MAP: Seat trả sơ đồ rỗng; NOT_ENOUGH_SEATS: không đủ ghế trống;
 * NO_INFANT_SEAT: đủ ghế trống nhưng thiếu ghế IIF cho người lớn có em bé đi kèm (INFANT_SEAT_AIRLINES).
 */
export const DATA_RETRY_CODES = ['NO_OFFER', 'EMPTY_SEAT_MAP', 'NOT_ENOUGH_SEATS', 'NO_INFANT_SEAT'] as const;
export type DataRetryCode = (typeof DATA_RETRY_CODES)[number];

/** Status booking sau khi xuất vé thành công (Ticket issue trả status thuộc BOOKING_STATUSES): đã xuất hoặc đang xuất */
export const TICKET_ISSUED_STATUSES: readonly BookingStatus[] = ['TICKETED', 'TICKETING'];

/** Trạng thái booking sau khi huỷ thành công (một giá trị của BOOKING_STATUSES), dùng cho Cancel và Retrieve sau Cancel */
export const CANCELLED_STATUS: BookingStatus = 'CANCEL';

/** Hãng xuất vé riêng cho từng hành khách, từng ghế và từng dịch vụ bổ trợ: số vé = travelers + seats + ancillaries */
export const TICKET_PER_SERVICE_AIRLINES: readonly string[] = ['VN', '9G'];

/** Hãng kiểm tickets ở Retrieve sau Ticket issue (có vé, đủ mọi số vé của Ticket issue). Hãng khác chỉ kiểm status */
export const RETRIEVE_TICKET_CHECK_AIRLINES: readonly string[] = ['VN', '9G'];

/** Loại vé: OPEN, EMD, EXCH (đổi), VOID (huỷ), RFND (hoàn) */
export type TicketType = 'OPEN' | 'EMD' | 'EXCH' | 'VOID' | 'RFND' | (string & {});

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