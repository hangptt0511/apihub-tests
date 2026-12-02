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

/** Trạng thái đặt chỗ (Booking status) */
export type BookingStatus =
    | 'HOLD'
    | 'TICKETING'
    | 'TICKETED'
    | 'CANCEL'
    | 'BOOK_ERROR'
    | (string & {});

/** Hạng ghế */
export enum SeatClass {
    ECONOMY = 'Economy',
    PREMIUM = 'Premium',
    Y = 'Y'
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