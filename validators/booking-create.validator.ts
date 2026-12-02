// validators/booking-create.validator.ts
import {test, expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as FO_MODELS from '../models/flight-order.model';
import { SuccessBookingSchema } from '../schemas/booking-create.schema';
import { BaseValidator } from './base.validator';
import { formatZodIssues } from '../utils/zod-helper';
import { ExpectedResponse } from '../data/flight-search.data';
import { FlightContext } from '../core/flight-context';
import { CreatedBooking } from '../models/flight-order.model';
import { asTicket, round2, sumPrices, toArray } from '../utils/flight.utils';
import { same, takeMatch } from '../validators/confirm-price.validator';

type Booking = FO_MODELS.Booking;
type BookingFlightInfo = FO_MODELS.BookingFlightInfo;

const BOOKING_STATUSES = ['HOLD', 'TICKETING', 'TICKETED', 'CANCEL', 'BOOK_ERROR'];

/** flightInfo có thể là object hoặc mảng (model và response không thống nhất), gom về mảng */
const infosOf = (b: Booking): BookingFlightInfo[] => toArray(b.flightInfo);

export class BookingCreateValidator extends BaseValidator {

    // =====================================================================
    // TẦNG 1: ENVELOPE THÀNH CÔNG
    // =====================================================================

    validateEnvelopeSuccess(response: ApiResponse<FO_MODELS.SuccessBooking>): void {
        expect.soft(Number(response.status), 'status phải là 200').toBe(200);
        expect.soft(response.result, 'result phải là "Succeeded"').toBe('Succeeded');
        expect.soft(response.error, 'error phải là null').toBeNull();
    }

    // =====================================================================
    // TẦNG 2-3: CẤU TRÚC, KIỂU, FIELD BẮT BUỘC
    // =====================================================================

    validateSchema(response: ApiResponse<FO_MODELS.SuccessBooking>): void {
        const result = SuccessBookingSchema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[BookingCreateValidator] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /** Model để field optional, nhưng booking tạo thành công thì phải có orderNumber và ít nhất một booking */
    validateSchemaNotEmpty(response: ApiResponse<FO_MODELS.SuccessBooking>): FO_MODELS.SuccessBooking {
        this.validateSchema(response);

        const data = response.data;
        if (!data?.orderNumber?.trim()) {
            throw new Error('[BookingCreateValidator] Thiếu orderNumber');
        }
        if (!data.bookings || data.bookings.length === 0) {
            throw new Error('[BookingCreateValidator] Danh sách bookings đang rỗng');
        }

        return data;
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<FO_MODELS.SuccessBooking>): FO_MODELS.SuccessBooking {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: FO_MODELS.SuccessBooking): void {
        const bookings = data.bookings ?? [];

        // Ghi PNR và status từng booking vào report, đặt trước các kiểm tra bên dưới
        // để test fail ở bước nào thì PNR vẫn còn trong report
        const annotations = test.info().annotations;
        if (bookings.length === 0) {
            annotations.push({ type: 'booking', description: 'response không có booking nào' });
        }
        bookings.forEach((b, i) => {
            annotations.push({
                type: 'booking',
                description: `#${i + 1} PNR ${b.pnrNumber ?? '-'} | status ${b.status ?? '-'}${data.orderNumber ? ` | order ${data.orderNumber}` : ''}`,
            });
        });

        // PNR không được trùng giữa các booking trong cùng order
        const pnrs = bookings.map((b) => b.pnrNumber);
        expect.soft(new Set(pnrs).size, 'pnrNumber bị trùng giữa các booking').toBe(pnrs.length);

        bookings.forEach((booking, i) => {
            const tag = `Booking ${i + 1} (${booking.pnrNumber})`;

            expect.soft(booking.pnrNumber?.trim(), `${tag}: thiếu pnrNumber`).toBeTruthy();
            expect.soft(booking.status, `${tag}: thiếu status`).toBeTruthy();
            if (booking.status) {
                expect.soft(BOOKING_STATUSES, `${tag}: status "${booking.status}" không nằm trong danh sách đã biết`)
                    .toContain(booking.status);
                expect.soft(String(booking.status), `${tag}: booking bị lỗi (BOOK_ERROR)`).not.toBe('BOOK_ERROR');
            }

            expect.soft(booking.travelers?.length ?? 0, `${tag}: travelers đang rỗng`).toBeGreaterThan(0);
            expect.soft(infosOf(booking).length, `${tag}: thiếu flightInfo`).toBeGreaterThan(0);

            this.validatePrices(booking, tag);
        });
    }

    /** Port từ script Postman: so khớp giá theo việc đã có vé hay chưa */
    private validatePrices(booking: Booking, tag: string): void {
        const infos = infosOf(booking);
        const fares = infos.flatMap((f) => f.fares ?? []);
        const seats = infos.flatMap((f) => f.seats ?? []);
        const ancillaries = infos.flatMap((f) => f.ancillaries ?? []);
        const expectedTotal = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));

        expect.soft(expectedTotal, `${tag}: flightInfo.totalPrice phải > 0`).toBeGreaterThan(0);

        const tickets = (booking.tickets ?? []).map(asTicket);

        if (tickets.length > 0) {
            // CÓ VÉ: giá từng vé khớp fare của đúng hành khách, tổng giá vé = totalPrice
            tickets.forEach((t) => {
                const tt = `${tag} ticket ${t.ticketNumber}`;
                const fare = fares.find((f) => f.travelerId === t.travelerId);

                expect.soft(fare, `${tt}: không có fare của traveler ${t.travelerId}`).toBeDefined();
                if (fare) {
                    expect
                        .soft(round2(t.price?.total ?? 0), `${tt}: giá vé khác giá fare của traveler ${t.travelerId}`)
                        .toBeCloseTo(round2(fare.price?.total ?? 0), 2);
                }
            });

            const sumTickets = round2(tickets.reduce((s, t) => s + (t.price?.total ?? 0), 0));
            expect
                .soft(expectedTotal, `${tag}: flightInfo.totalPrice khác tổng price.total của các ticket (${sumTickets})`)
                .toBeCloseTo(sumTickets, 2);
        } else {
            // CHƯA CÓ VÉ: totalPrice = fares + seats + ancillaries
            const sum = round2(sumPrices(fares) + sumPrices(seats) + sumPrices(ancillaries));
            expect
                .soft(expectedTotal, `${tag}: chưa có ticket nên totalPrice phải bằng fares + seats + ancillaries (${sum})`)
                .toBeCloseTo(sum, 2);
        }
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Giá, tiền tệ, hành khách và ghế trong response phải khớp với request đã gửi */
    validateMatchesRequest(request: FO_MODELS.FlightOrderRequest, data: FO_MODELS.SuccessBooking): void {
        const bookings = data.bookings ?? [];
        const infos = bookings.flatMap(infosOf);

        // --- Giá và tiền tệ: giá không được thay đổi so với confirm price ---
        const total = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));
        expect
            .soft(total, `Tổng totalPrice của các booking khác confirmPrice.totalAmount trong request`)
            .toBeCloseTo(round2(request.confirmPrice.totalAmount), 2);

        infos.forEach((f, i) => {
            if (f.currency) {
                expect.soft(f.currency, `flightInfo ${i + 1}: currency khác confirmPrice.currency`)
                    .toBe(request.confirmPrice.currency);
            }
        });

        // --- Hành khách: mỗi hành khách trong request phải có trong ít nhất một booking ---
        const travelerIds = new Set(bookings.flatMap((b) => (b.travelers ?? []).map((t) => t.id)));
        request.travelers.forEach((t) => {
            expect.soft(travelerIds.has(t.id), `Traveler ${t.id} không có trong response`).toBe(true);
        });

        // --- Ghế và dịch vụ đã chọn ---
        // Nếu số booking bằng số flightOfferRequest (mỗi chặng một booking) thì đối chiếu theo vị trí
        // để hai chặng không lẫn nhau. Nếu khác (ví dụ một booking gộp cả hai chặng) thì gộp hết.
        const pairByIndex = bookings.length === request.flightOfferRequests.length;
        const infosOfOffer = (index: number) => (pairByIndex ? infosOf(bookings[index]) : infos);

        const allSeats = infos.flatMap((f) => f.seats ?? []);
        const allAncillaries = infos.flatMap((f) => f.ancillaries ?? []);
        const usedSeats = new Set<(typeof allSeats)[number]>();
        const usedAncillaries = new Set<(typeof allAncillaries)[number]>();

        request.flightOfferRequests.forEach((fo, index) => {
            const offerInfos = infosOfOffer(index);
            const seats = offerInfos.flatMap((f) => f.seats ?? []);
            const ancillaries = offerInfos.flatMap((f) => f.ancillaries ?? []);

            (fo.seatOfferRequests ?? []).forEach((req) => {
                const candidates = seats.filter(
                    (s) =>
                        same(s.travelerId, req.travelerId) &&
                        same(s.segmentId, req.segmentId) &&
                        same(s.rowNumber, req.rowNumber) &&
                        same(s.columnId, req.columnId),
                );
                const found = takeMatch(candidates, usedSeats, req.itineraryId);
                const actual =
                    seats
                        .filter((s) => same(s.travelerId, req.travelerId))
                        .map((s) => `${s.rowNumber}${s.columnId} (${s.itineraryId}-${s.segmentId})`)
                        .join(', ') || 'không có ghế nào';
                expect
                    .soft(
                        found,
                        `Chặng ${index + 1}: ghế ${req.rowNumber}${req.columnId} (traveler ${req.travelerId}) không có trong booking. Ghế của traveler này trong booking: ${actual}`,
                    )
                    .toBeDefined();
            });

            // Đối chiếu theo category + traveler (+ itinerary), vì response không trả lại id dịch vụ
            (fo.ancillaryOfferRequests ?? []).forEach((req) => {
                const candidates = ancillaries.filter(
                    (a) => same(a.category, req.category) && same(a.travelerId, req.travelerId),
                );
                const found = takeMatch(candidates, usedAncillaries, req.itineraryId);
                expect
                    .soft(
                        found,
                        `Chặng ${index + 1}: ancillary ${req.category} id ${req.id} (traveler ${req.travelerId}) không có trong booking`,
                    )
                    .toBeDefined();
            });
        });
    }

    /**
     * Trạng thái phải phù hợp với request: issueTicket = true thì đã/đang xuất vé, ngược lại là HOLD.
     */
    validateStatusForRequest(request: FO_MODELS.FlightOrderRequest, data: FO_MODELS.SuccessBooking): void {
        const expected = request.issueTicket ? ['TICKETING', 'TICKETED'] : ['HOLD'];
        (data.bookings ?? []).forEach((b, i) => {
            expect
                .soft(expected, `Booking ${i + 1}: status "${b.status}" không phù hợp với issueTicket = ${!!request.issueTicket}`)
                .toContain(String(b.status));
        });
    }

    /**
     * Lưu orderNumber, pnrNumber và totalPrice của từng booking vào context.
     * Dùng expect cứng vì thiếu PNR thì các bước sau (lấy chi tiết, xuất vé, hủy) không chạy được.
     */
    selectAndStore(data: FO_MODELS.SuccessBooking, context: FlightContext): CreatedBooking[] {
        const stored: CreatedBooking[] = (data.bookings ?? []).map((b, i) => {
            const total = round2(infosOf(b).reduce((s, f) => s + (f.totalPrice ?? 0), 0));
            expect(b.pnrNumber, `Booking ${i + 1}: thiếu pnrNumber`).toBeTruthy();
            expect(total, `Booking ${i + 1}: totalPrice phải > 0`).toBeGreaterThan(0);

            return {
                bookingIndex: i + 1,
                pnrNumber: b.pnrNumber!,
                totalPrice: total,
                status: b.status ? String(b.status) : undefined,
                airline: b.airline,
            };
        });

        expect(stored.length, 'Không có booking nào để lưu').toBeGreaterThan(0);
        context.setBookings(data.orderNumber, stored);
        return stored;
    }

    // =====================================================================
    // TẦNG 6: RESPONSE LỖI (NEGATIVE)
    // =====================================================================

    validateError(response: ApiResponse<unknown>, expected: ExpectedResponse): void {
        expect.soft(response.result, 'result phải là "Failed"').toBe('Failed');
        expect.soft(Number(response.status), 'status không khớp').toBe(expected.status);
        expect.soft(response.error?.code, 'error.code không khớp').toBe(expected.code);
        expect.soft(response.error?.message, 'error.message không khớp').toBe(expected.message);
        if (expected.data) {
            expect.soft(response.error?.data, 'error.data không khớp').toEqual(expected.data);
        }
        expect.soft(response.data, 'data phải là null').toBeNull();
    }
}