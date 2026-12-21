// models/add-on.model.ts
/**
 * Ghế và dịch vụ của một quotation / booking (Confirm price, Create booking, Retrieve), dùng để so giữa
 * hai bước liền nhau (specs/flows/booking.md 5.7a, 6.6a). Hàm dựng ở utils/add-on.util.ts.
 * Id dạng số hoặc chuỗi đều chuyển thành chuỗi; thiếu thì '-'. Giá đã round2.
 */

export interface SeatItem {
    travelerId: string;
    itineraryId: string;
    segmentId: string;
    rowNumber: string;
    columnId: string;
    /** price.total */
    total: number;
}

export interface AncillaryItem {
    travelerId: string;
    itineraryId: string;
    segmentId: string;
    category: string;
    name: string;
    quantity: string;
    /** price.total */
    total: number;
}

export interface AddOnSnapshot {
    seats: SeatItem[];
    ancillaries: AncillaryItem[];
}
