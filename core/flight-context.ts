// core/flight-context.ts
import { TripSelection } from '../models/flight-search.model';
import { SeatSelection } from '../models/seat-offer.model';
import { AncillarySelection } from '../models/ancillary-offer.model';
import { ConfirmedQuotation } from '../models/confirm-price.model';
import { CreatedBooking } from '../models/flight-order.model';
import { IssuedBooking } from '../models/ticket-issue.model';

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
        if (!trip) throw new Error(`No data for trip ${tripIndex}. Call search and store the selection first.`);
        return trip;
    }

    all(): TripSelection[] {
        return [...this.trips.values()].sort((a, b) => a.tripIndex - b.tripIndex);
    }

    /**
     * Xoá chuyến, ghế, dịch vụ đã chọn của các chặng `tripIndexes` (mặc định mọi chặng) và kết quả confirm price,
     * trước khi chạy lại lượt mới của booking flow. Booking đã tạo được giữ nguyên.
     */
    clearSelections(tripIndexes?: number[]): void {
        const targets = tripIndexes ?? [
            ...new Set([
                ...this.trips.keys(),
                ...this.seatSessionKeys.keys(),
                ...this.seats.keys(),
                ...this.ancillarySessionKeys.keys(),
                ...this.ancillary.keys(),
            ]),
        ];
        for (const t of targets) {
            this.trips.delete(t);
            this.seatSessionKeys.delete(t);
            this.seats.delete(t);
            this.ancillarySessionKeys.delete(t);
            this.ancillary.delete(t);
        }
        this.quotations = [];
    }

    // ---------- Seat ----------
    setSeatSessionKey(tripIndex: number, key: string): void {
        this.seatSessionKeys.set(tripIndex, key);
    }

    getSeatSessionKey(tripIndex = 1): string {
        const key = this.seatSessionKeys.get(tripIndex);
        if (!key) throw new Error(`No seatSessionKey for trip ${tripIndex}. Call seat offers and store it first.`);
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
        if (!seat) throw new Error(`No seat #${seatIndex} for trip ${tripIndex}. Call seat offers and store it first.`);
        return seat;
    }

    // ---------- Ancillary ----------
    setAncillarySessionKey(tripIndex: number, key: string): void {
        this.ancillarySessionKeys.set(tripIndex, key);
    }

    getAncillarySessionKey(tripIndex = 1): string {
        const key = this.ancillarySessionKeys.get(tripIndex);
        if (!key) throw new Error(`No ancillarySessionKey for trip ${tripIndex}. Call ancillary offers and store it first.`);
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
        if (!item) throw new Error(`No baggageId #${index} for trip ${tripIndex}.`);
        return item.id;
    }

    /** index 1-based: getMealId(1) = mealIdS1 */
    getMealId(index: number, tripIndex = 1): string {
        const item = this.getAncillaryItems(tripIndex).filter((a) => a.category === 'MEAL')[index - 1];
        if (!item) throw new Error(`No mealId #${index} for trip ${tripIndex}.`);
        return item.id;
    }

    // ---------- Confirm price ----------
    setQuotations(quotations: ConfirmedQuotation[]): void {
        this.quotations = [...quotations];
    }

    getTotalPrice(): number {
        if (this.quotations.length === 0) throw new Error('No totalPrice. Call confirm price and store it first.');
        return Math.round(this.quotations.reduce((s, q) => s + q.totalPrice, 0) * 100) / 100;
    }

    getQuotationSessionKey(index = 1): string {
        const key = this.quotations[index - 1]?.sessionKey;
        if (!key) throw new Error(`No sessionKey for quotation #${index}. Call confirm price and store it first.`);
        return key;
    }

    allQuotations(): ConfirmedQuotation[] {
        return [...this.quotations];
    }

    // ---------- Create Booking  ----------
    private orderNumbers: string[] = [];
    private bookings: CreatedBooking[] = [];

    /** Ghi đè toàn bộ, tránh dữ liệu cũ của lần tạo booking trước */
    setBookings(orderNumber: string | undefined, bookings: CreatedBooking[]): void {
        this.orderNumbers = orderNumber ? [orderNumber] : [];
        this.bookings = [...bookings];
    }

    /**
     * Thêm booking của một lần gọi Create (booking flow retry: lượt sau chỉ đặt chặng lỗi, booking lượt trước giữ lại).
     * bookingIndex đánh lại liên tục theo thứ tự thêm.
     */
    addBookings(orderNumber: string | undefined, bookings: CreatedBooking[]): void {
        if (orderNumber && !this.orderNumbers.includes(orderNumber)) this.orderNumbers.push(orderNumber);
        const start = this.bookings.length;
        this.bookings.push(...bookings.map((b, i) => ({ ...b, bookingIndex: start + i + 1 })));
    }

    /** orderNumber của lần tạo booking đầu tiên */
    getOrderNumber(): string {
        const orderNumber = this.orderNumbers[0];
        if (!orderNumber) throw new Error('No orderNumber. Create a booking and store it first.');
        return orderNumber;
    }

    /** Mọi orderNumber đã tạo trong test, theo thứ tự */
    allOrderNumbers(): string[] {
        return [...this.orderNumbers];
    }

    /** index 1-based. Postman cũ chỉ lấy bookings[0] */
    getPnr(index = 1): string {
        const pnr = this.bookings[index - 1]?.pnrNumber;
        if (!pnr) throw new Error(`No pnrNumber for booking #${index}. Create a booking and store it first.`);
        return pnr;
    }

    getBookingTotalPrice(index = 1): number {
        const b = this.bookings[index - 1];
        if (!b) throw new Error(`No booking #${index}. Create a booking and store it first.`);
        return b.totalPrice;
    }

    /** Currency của quotation đã confirm, dùng để dựng confirmPrice */
    getCurrency(): string {
        const c = this.quotations[0]?.currency;
        if (!c) throw new Error('No currency. Call confirm price and store it first.');
        return c;
    }

    allBookings(): CreatedBooking[] {
        return [...this.bookings];
    }

    // ---------- Cancel ----------
    /** PNR đã huỷ thành công trong test, cleanup (registerCreatedId) bỏ qua */
    private readonly cancelled = new Set<string>();

    setCancelled(pnrNumber: string): void {
        this.cancelled.add(pnrNumber.trim());
    }

    isCancelled(pnrNumber: string): boolean {
        return this.cancelled.has(pnrNumber.trim());
    }

    // ---------- Ticket Issue ----------
    /** Theo PNR: MP_RT có 2 PNR, xuất vé từng PNR */
    private readonly issued = new Map<string, IssuedBooking>();

    setIssued(issued: IssuedBooking): void {
        this.issued.set(issued.pnrNumber, { ...issued, ticketNumbers: [...issued.ticketNumbers] });
    }

    getIssued(pnrNumber: string): IssuedBooking {
        const issued = this.issued.get(pnrNumber);
        if (!issued) throw new Error(`PNR ${pnrNumber} has no ticket yet. Call ticket issue and store it first.`);
        return { ...issued, ticketNumbers: [...issued.ticketNumbers] };
    }
}