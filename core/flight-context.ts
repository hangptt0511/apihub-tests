// core/flight-context.ts
import { TripSelection } from '../models/flight-search.model';
import { SeatSelection } from '../models/seat-offer.model';
import { AncillarySelection } from '../models/ancillary-offer.model';
import { ConfirmedQuotation } from '../models/confirm-price.model';
import { CreatedBooking } from '../models/flight-order.model';

/** Mỗi test có một instance riêng (qua fixture) nên chạy parallel không bị đè biến như environment Postman. */
export class FlightContext {
    private readonly trips = new Map<number, TripSelection>();
    private readonly seatSessionKeys = new Map<number, string>();
    private readonly seats = new Map<number, SeatSelection[]>();
    private readonly ancillarySessionKeys = new Map<number, string>();
    private readonly ancillary = new Map<number, AncillarySelection[]>();
    private quotations: ConfirmedQuotation[] = [];

    // ---------- Flight search ----------
    setTrips(selections: (TripSelection | undefined)[]): void {
        selections.forEach((s) => s && this.trips.set(s.tripIndex, s));
    }

    get(tripIndex: number): TripSelection {
        const trip = this.trips.get(tripIndex);
        if (!trip) throw new Error(`Chưa có dữ liệu cho chặng ${tripIndex}. Hãy gọi search và lưu selection trước.`);
        return trip;
    }

    all(): TripSelection[] {
        return [...this.trips.values()].sort((a, b) => a.tripIndex - b.tripIndex);
    }

    // ---------- Seat ----------
    setSeatSessionKey(tripIndex: number, key: string): void {
        this.seatSessionKeys.set(tripIndex, key);
    }

    getSeatSessionKey(tripIndex = 1): string {
        const key = this.seatSessionKeys.get(tripIndex);
        if (!key) throw new Error(`Chưa có seatSessionKey cho chặng ${tripIndex}. Hãy gọi seat offers và lưu trước.`);
        return key;
    }

    /** Ghi đè ghế của chặng `tripIndex`, không ảnh hưởng chặng khác */
    setSeats(tripIndex: number, seats: SeatSelection[]): void {
        this.seats.set(tripIndex, [...seats]);
    }

    /** Trả về [] nếu chặng chưa chọn ghế */
    getSeats(tripIndex = 1): SeatSelection[] {
        return [...(this.seats.get(tripIndex) ?? [])];
    }

    /** seatIndex 1-based */
    getSeat(seatIndex: number, tripIndex = 1): SeatSelection {
        const seat = this.getSeats(tripIndex).find((s) => s.seatIndex === seatIndex);
        if (!seat) throw new Error(`Chưa có ghế số ${seatIndex} của chặng ${tripIndex}. Hãy gọi seat offers và lưu trước.`);
        return seat;
    }

    // ---------- Ancillary ----------
    setAncillarySessionKey(tripIndex: number, key: string): void {
        this.ancillarySessionKeys.set(tripIndex, key);
    }

    getAncillarySessionKey(tripIndex = 1): string {
        const key = this.ancillarySessionKeys.get(tripIndex);
        if (!key) throw new Error(`Chưa có ancillarySessionKey cho chặng ${tripIndex}. Hãy gọi ancillary offers và lưu trước.`);
        return key;
    }

    /** Ghi đè dịch vụ của chặng `tripIndex` */
    setAncillary(tripIndex: number, items: AncillarySelection[]): void {
        this.ancillary.set(tripIndex, [...items]);
    }

    /** Trả về [] nếu chặng chưa chọn dịch vụ */
    getAncillaryItems(tripIndex = 1): AncillarySelection[] {
        return [...(this.ancillary.get(tripIndex) ?? [])];
    }

    /** index 1-based: getBaggageId(1) = baggageIdS1 */
    getBaggageId(index: number, tripIndex = 1): string {
        const item = this.getAncillaryItems(tripIndex).filter((a) => a.category === 'BAGGAGE')[index - 1];
        if (!item) throw new Error(`Chưa có baggageId số ${index} của chặng ${tripIndex}.`);
        return item.id;
    }

    /** index 1-based: getMealId(1) = mealIdS1 */
    getMealId(index: number, tripIndex = 1): string {
        const item = this.getAncillaryItems(tripIndex).filter((a) => a.category === 'MEAL')[index - 1];
        if (!item) throw new Error(`Chưa có mealId số ${index} của chặng ${tripIndex}.`);
        return item.id;
    }

    // ---------- Confirm price ----------
    setQuotations(quotations: ConfirmedQuotation[]): void {
        this.quotations = [...quotations];
    }

    getTotalPrice(): number {
        if (this.quotations.length === 0) throw new Error('Chưa có totalPrice. Hãy gọi confirm price và lưu trước.');
        return Math.round(this.quotations.reduce((s, q) => s + q.totalPrice, 0) * 100) / 100;
    }

    getQuotationSessionKey(index = 1): string {
        const key = this.quotations[index - 1]?.sessionKey;
        if (!key) throw new Error(`Chưa có sessionKey của quotation số ${index}. Hãy gọi confirm price và lưu trước.`);
        return key;
    }

    allQuotations(): ConfirmedQuotation[] {
        return [...this.quotations];
    }

    // ---------- Create Booking  ----------
    private orderNumber?: string;
    private bookings: CreatedBooking[] = [];

    /** Ghi đè toàn bộ, tránh dữ liệu cũ của lần tạo booking trước */
    setBookings(orderNumber: string | undefined, bookings: CreatedBooking[]): void {
        this.orderNumber = orderNumber;
        this.bookings = [...bookings];
    }

    getOrderNumber(): string {
        if (!this.orderNumber) throw new Error('Chưa có orderNumber. Hãy tạo booking và lưu trước.');
        return this.orderNumber;
    }

    /** index 1-based. Postman cũ chỉ lấy bookings[0] */
    getPnr(index = 1): string {
        const pnr = this.bookings[index - 1]?.pnrNumber;
        if (!pnr) throw new Error(`Chưa có pnrNumber của booking số ${index}. Hãy tạo booking và lưu trước.`);
        return pnr;
    }

    getBookingTotalPrice(index = 1): number {
        const b = this.bookings[index - 1];
        if (!b) throw new Error(`Chưa có booking số ${index}. Hãy tạo booking và lưu trước.`);
        return b.totalPrice;
    }

    /** Currency của quotation đã confirm, dùng để dựng confirmPrice */
    getCurrency(): string {
        const c = this.quotations[0]?.currency;
        if (!c) throw new Error('Chưa có currency. Hãy gọi confirm price và lưu trước.');
        return c;
    }

    allBookings(): CreatedBooking[] {
        return [...this.bookings];
    }
}