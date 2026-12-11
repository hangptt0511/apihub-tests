// models/price.model.ts
/**
 * Dạng giá chung của mọi bước (Search, Confirm price, Create booking, Retrieve), dùng để so giá giữa
 * hai bước liền nhau (specs/price-match.md mục 3.1). Hàm dựng ở utils/price.util.ts.
 */

/** Một fare: mỗi loại khách một fare, giá tính cho một người */
export interface FareSnapshot {
    /** travelerType; thiếu thì không kiểm loại khách */
    type?: string;
    /** price.total, đã round2 */
    total: number;
}

export interface PriceSnapshot {
    /** travelerId → fare (travelerId đánh theo loại khách, giống nhau giữa các bước) */
    fares: Record<string, FareSnapshot>;
    /** Giá vé: Search = fareOption.totalPrice; bước sau = totalPrice − ghế − dịch vụ. Đã round2 */
    fareTotal: number;
    /** Ghế + dịch vụ; Search không có (undefined) */
    addOnTotal?: number;
    currency?: string;
}
