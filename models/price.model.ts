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
    /** Thành phần của price (thiếu tính là 0), chỉ để in trong message so giữa hai bước; không so riêng (PM12). Đã round2 */
    parts?: FarePriceParts;
}

/** Thành phần giá một fare: total = base + taxes + serviceFee − commission − discount */
export interface FarePriceParts {
    base: number;
    taxes: number;
    serviceFee: number;
    commission: number;
    discount: number;
}

export interface PriceSnapshot {
    /** travelerId → fare (travelerId đánh theo loại khách, giống nhau giữa các bước) */
    fares: Record<string, FareSnapshot>;
    /** Σ flightInfo.totalPrice (tổng thật = fares + ghế + dịch vụ, specs/price-match.md PM11); Search không có (undefined). Đã round2 */
    totalPrice?: number;
    /** Giá vé: Search = fareOption.totalPrice; bước sau = totalPrice − ghế − dịch vụ. Đã round2 */
    fareTotal: number;
    /** Σ seats.price.total, Σ ancillaries.price.total (in trong message so totalPrice); Search không có (undefined) */
    seatTotal?: number;
    ancillaryTotal?: number;
    /** Ghế + dịch vụ; Search không có (undefined) */
    addOnTotal?: number;
    currency?: string;
}
