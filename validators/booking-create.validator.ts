import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as FO_MODELS from '../models/flight-order.model';
import { SuccessBookingSchema } from '../schemas/booking-create.schema';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { CreatedBooking } from '../models/flight-order.model';
import {
    asTicket,
    expectedFlightsOf,
    fareTotalMismatchMessage,
    fareTotalOf,
    flightKeysOf,
    groupTripsByOffer,
    itineraryFlightKey,
    bookingTag,
    priceMismatchMessage,
    round2,
    totalPriceMismatchMessage,
    sumPrices,
    toArray,
    type TripCandidate,
} from '../utils/flight.utils';
import type { ConfirmedQuotation } from '../models/confirm-price.model';
import { failedLegsOf, type LegRef } from '../utils/booking-retry.util';
import { same, takeMatch } from '../validators/confirm-price.validator';
import { BOOKING_STATUSES, TICKET_SERVICE_TYPE } from '../models/enums';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { snapshotOfAddOns } from '../utils/add-on.util';
import { expectAddOnListsMatch } from './add-on-match.validator';
import { expectFlightListsMatch } from './flight-match.validator';
import { expectPriceListsMatch } from './price-match.validator';
import { expectSeatListsMatch } from './seat-match.validator';

type Booking = FO_MODELS.Booking;
type BookingFlightInfo = FO_MODELS.BookingFlightInfo;

/** flightInfo có thể là object hoặc mảng (model và response không thống nhất), gom về mảng */
const infosOf = (b: Booking): BookingFlightInfo[] => toArray(b.flightInfo);

export class BookingCreateValidator extends BaseValidator<FO_MODELS.SuccessBooking> {
    protected readonly name = 'BookingCreateValidator';
    protected readonly schema = SuccessBookingSchema;

    /** Booking tạo thành công phải có orderNumber và ít nhất một booking */
    protected assertUsable(data: FO_MODELS.SuccessBooking): void {
        if (!data.orderNumber?.trim()) {
            throw new Error(`[${this.name}] Missing orderNumber`);
        }
        if (!data.bookings || data.bookings.length === 0) {
            throw new Error(`[${this.name}] bookings is empty`);
        }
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

        // PNR / order không gắn annotation: flow ghi response vào adapter log trước mọi kiểm tra
        // (flow/booking-log.adapter.ts), khối log in PNR cả khi pass lẫn fail

        // PNR không được trùng giữa các booking trong cùng order
        const pnrs = bookings.map((b) => b.pnrNumber);
        expect.soft(new Set(pnrs).size, 'Duplicate pnrNumber across bookings').toBe(pnrs.length);

        bookings.forEach((booking, i) => {
            const tag = bookingTag(booking.pnrNumber, i + 1);

            expect.soft(booking.pnrNumber?.trim(), `${tag}: missing pnrNumber`).toBeTruthy();
            expect.soft(booking.status, `${tag}: missing status`).toBeTruthy();
            if (booking.status) {
                expect.soft(BOOKING_STATUSES, `${tag}: status "${booking.status}" is not a known value`)
                    .toContain(booking.status);
                expect.soft(String(booking.status), `${tag}: booking failed (BOOK_ERROR)`).not.toBe('BOOK_ERROR');
            }

            expect.soft(booking.travelers?.length ?? 0, `${tag}: travelers is empty`).toBeGreaterThan(0);
            expect.soft(infosOf(booking).length, `${tag}: missing flightInfo`).toBeGreaterThan(0);

            this.validatePrices(booking, tag);
        });
    }

    /** So khớp giá theo việc đã có vé hay chưa */
    private validatePrices(booking: Booking, tag: string): void {
        const infos = infosOf(booking);
        const fares = infos.flatMap((f) => f.fares ?? []);
        const seats = infos.flatMap((f) => f.seats ?? []);
        const ancillaries = infos.flatMap((f) => f.ancillaries ?? []);
        const expectedTotal = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));

        expect.soft(expectedTotal, `${tag}: flightInfo.totalPrice must be > 0`).toBeGreaterThan(0);

        // Từng fare: price.total = base + taxes + serviceFee - commission - discount
        fares.forEach((f) => {
            expect
                .soft(
                    round2(f.price?.total ?? 0),
                    fareTotalMismatchMessage(`${tag} fares.travelerId (${f.travelerId})`, f.price),
                )
                .toBeCloseTo(fareTotalOf(f.price), 2);
        });

        const tickets = (booking.tickets ?? []).map(asTicket);

        if (tickets.length > 0) {
            // CÓ VÉ: giá từng vé chuyến bay khớp fare của đúng hành khách, tổng giá mọi vé = totalPrice.
            // Vé ghế / dịch vụ (VN, 9G xuất vé riêng) chỉ tính vào tổng
            const serviceTypes: readonly string[] = Object.values(TICKET_SERVICE_TYPE);
            tickets.filter((t) => !serviceTypes.includes(t.serviceType ?? '')).forEach((t) => {
                const tt = `${tag} ticket ${t.ticketNumber}`;
                const fare = fares.find((f) => f.travelerId === t.travelerId);

                expect.soft(fare, `${tt}: no fare for traveler ${t.travelerId}`).toBeDefined();
                if (fare) {
                    expect
                        .soft(round2(t.price?.total ?? 0), `${tt}: ticket price differs from fare price of traveler ${t.travelerId}`)
                        .toBeCloseTo(round2(fare.price?.total ?? 0), 2);
                }
            });

            const sumTickets = round2(tickets.reduce((s, t) => s + (t.price?.total ?? 0), 0));
            expect
                .soft(expectedTotal, priceMismatchMessage(`${tag} flightInfo.totalPrice`, expectedTotal, 'sum of tickets', sumTickets))
                .toBeCloseTo(sumTickets, 2);
        } else {
            // CHƯA CÓ VÉ: totalPrice = Σ fares.total + seats + ancillaries (phí, hoa hồng, giảm giá đã nằm trong fares.total)
            const parts = { fares: sumPrices(fares), seats: sumPrices(seats), ancillaries: sumPrices(ancillaries) };
            expect
                .soft(expectedTotal, totalPriceMismatchMessage(tag, expectedTotal, parts))
                .toBeCloseTo(round2(parts.fares + parts.seats + parts.ancillaries), 2);
        }
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Giá, tiền tệ, hành khách và dịch vụ trong response phải khớp với request đã gửi (ghế: validateSeatsMatchRequest) */
    validateMatchesRequest(request: FO_MODELS.FlightOrderRequest, data: FO_MODELS.SuccessBooking): void {
        const bookings = data.bookings ?? [];
        const infos = bookings.flatMap(infosOf);

        // --- Giá và tiền tệ: giá không được thay đổi so với confirm price ---
        const total = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));
        expect
            .soft(total, `Sum of booking totalPrice differs from confirmPrice.totalAmount in request`)
            .toBeCloseTo(round2(request.confirmPrice.totalAmount), 2);

        infos.forEach((f, i) => {
            if (f.currency) {
                expect.soft(f.currency, `flightInfo ${i + 1}: currency differs from confirmPrice.currency`)
                    .toBe(request.confirmPrice.currency);
            }
        });

        // --- Hành khách: mỗi hành khách trong request phải có trong ít nhất một booking ---
        const travelerIds = new Set(bookings.flatMap((b) => (b.travelers ?? []).map((t) => t.id)));
        request.travelers.forEach((t) => {
            expect.soft(travelerIds.has(t.id), `Traveler ${t.id} not found in response`).toBe(true);
        });

        // --- Dịch vụ đã chọn ---
        // Nếu số booking bằng số flightOfferRequest (mỗi chặng một booking) thì đối chiếu theo vị trí
        // để hai chặng không lẫn nhau. Nếu khác (ví dụ một booking gộp cả hai chặng) thì gộp hết.
        const pairByIndex = bookings.length === request.flightOfferRequests.length;
        const infosOfOffer = (index: number) => (pairByIndex ? infosOf(bookings[index]) : infos);

        const allAncillaries = infos.flatMap((f) => f.ancillaries ?? []);
        const usedAncillaries = new Set<(typeof allAncillaries)[number]>();

        request.flightOfferRequests.forEach((fo, index) => {
            const offerInfos = infosOfOffer(index);
            const ancillaries = offerInfos.flatMap((f) => f.ancillaries ?? []);

            // Đối chiếu theo category + traveler (+ itinerary), vì response không trả lại id dịch vụ
            (fo.ancillaryOfferRequests ?? []).forEach((req) => {
                const candidates = ancillaries.filter(
                    (a) => same(a.category, req.category) && same(a.travelerId, req.travelerId),
                );
                const found = takeMatch(candidates, usedAncillaries, req.itineraryId);
                expect
                    .soft(
                        found,
                        `Trip ${index + 1}: ancillary ${req.category} id ${req.id} (traveler ${req.travelerId}) not found in booking`,
                    )
                    .toBeDefined();
            });
        });
    }

    /**
     * Ghế đã đặt đúng ghế đã chọn: đủ, không thừa, `name` khớp hàng + cột.
     * Số booking = số flightOfferRequest thì so theo vị trí; khác (gộp / tách PNR) thì so cả order.
     */
    validateSeatsMatchRequest(request: FO_MODELS.FlightOrderRequest, data: FO_MODELS.SuccessBooking): void {
        expectSeatListsMatch(
            'create',
            (data.bookings ?? []).map((b, i) => ({
                tag: bookingTag(b.pnrNumber, i + 1),
                seats: infosOf(b).flatMap((f) => f.seats ?? []),
            })),
            request.flightOfferRequests.map((fo) => fo.seatOfferRequests ?? []),
            `Order ${data.orderNumber ?? '-'}`,
        );
    }

    /**
     * Giá không đổi so với Confirm price của cùng lượt (specs/price-match.md mục 4.3): giá vé, ghế + dịch vụ,
     * từng fare theo travelerId, currency. Số booking = số quotation thì so theo vị trí; khác (gộp / tách PNR) thì so cả order.
     */
    validatePricesMatchConfirm(quotations: ConfirmedQuotation[], data: FO_MODELS.SuccessBooking): void {
        expectPriceListsMatch(
            (data.bookings ?? []).map((b, i) => ({ tag: bookingTag(b.pnrNumber, i + 1), price: snapshotOfFlightInfos(infosOf(b)) })),
            'confirm',
            quotations.map((q) => ({ tag: `Quotation ${q.quotationIndex}`, price: q.price })),
            `Order ${data.orderNumber ?? '-'}`,
            { detailed: true },
        );
    }

    /**
     * Ghế và dịch vụ giống Confirm price của cùng lượt (specs/flows/booking.md 5.7a): không thiếu, không thừa, cùng giá từng phần tử.
     * Số booking = số quotation thì so theo vị trí; khác (gộp / tách PNR) thì so cả order, bỏ itineraryId.
     */
    validateAddOnsMatchConfirm(quotations: ConfirmedQuotation[], data: FO_MODELS.SuccessBooking): void {
        expectAddOnListsMatch(
            (data.bookings ?? []).map((b, i) => ({ tag: bookingTag(b.pnrNumber, i + 1), addOns: snapshotOfAddOns(infosOf(b)) })),
            'confirm',
            quotations.map((q) => ({ tag: `Quotation ${q.quotationIndex}`, addOns: q.addOns })),
            `Order ${data.orderNumber ?? '-'}`,
        );
    }

    /**
     * Chuyến bay đã đặt đúng chuyến đã chọn ở Search, không thiếu, không thừa itinerary. `trips`: chuyến đã chọn của lượt này
     * theo thứ tự gửi request. Số booking = số offer thì so theo vị trí; khác (gộp / tách PNR) thì so cả order.
     */
    validateItinerariesMatchSearch(trips: TripCandidate[], data: FO_MODELS.SuccessBooking): void {
        expectFlightListsMatch(
            (data.bookings ?? []).map((b, i) => ({ tag: bookingTag(b.pnrNumber, i + 1), keys: flightKeysOf(b.flightInfo) })),
            'search',
            groupTripsByOffer(trips).map(expectedFlightsOf),
            `Order ${data.orderNumber ?? '-'}`,
        );
    }

    /**
     * Trạng thái phải phù hợp với request: issueTicket = true thì đã/đang xuất vé, ngược lại là HOLD.
     */
    validateStatusForRequest(request: FO_MODELS.FlightOrderRequest, data: FO_MODELS.SuccessBooking): void {
        const expected = request.issueTicket ? ['TICKETING', 'TICKETED'] : ['HOLD'];
        (data.bookings ?? []).forEach((b, i) => {
            expect
                .soft(expected, `${bookingTag(b.pnrNumber, i + 1)}: status "${b.status}" does not match issueTicket = ${!!request.issueTicket}`)
                .toContain(String(b.status));
        });
    }

    /**
     * Lưu orderNumber, pnrNumber và totalPrice của từng booking vào context, kèm `issueTicket` của request đã gửi.
     * Dùng expect cứng vì thiếu PNR thì các bước sau (lấy chi tiết, xuất vé, hủy) không chạy được.
     */
    selectAndStore(data: FO_MODELS.SuccessBooking, context: FlightContext, issueTicket = false): CreatedBooking[] {
        const stored: CreatedBooking[] = (data.bookings ?? []).map((b, i) => {
            const total = round2(infosOf(b).reduce((s, f) => s + (f.totalPrice ?? 0), 0));
            const tag = bookingTag(b.pnrNumber, i + 1);
            expect(b.pnrNumber, `${tag}: missing pnrNumber`).toBeTruthy();
            expect(total, `${tag}: totalPrice must be > 0`).toBeGreaterThan(0);

            return {
                bookingIndex: i + 1,
                pnrNumber: b.pnrNumber!,
                totalPrice: total,
                price: snapshotOfFlightInfos(infosOf(b)),
                flightKeys: flightKeysOf(b.flightInfo),
                addOns: snapshotOfAddOns(infosOf(b)),
                issueTicket,
                status: b.status ? String(b.status) : undefined,
                // Retrieve / xuất vé cần hãng: thiếu booking.airline thì lấy hãng xuất vé của flightInfo
                airline: b.airline || infosOf(b)[0]?.selectedValidatingAirlineCode,
            };
        });

        expect(stored.length, 'No booking to store').toBeGreaterThan(0);
        // Cộng dồn: booking flow retry có thể tạo booking qua nhiều lần gọi Create (mỗi test một context mới)
        context.addBookings(data.orderNumber, stored);
        return stored;
    }

    // =====================================================================
    // CREATE BOOKING LỖI CÓ RETRY (specs/flows/booking.md mục 10.4)
    // =====================================================================

    /**
     * Response Create lỗi (đã được bảng retry chấp nhận): lấy booking thành công và chặng lỗi.
     * - Order chỉ có một flightOfferRequest (1 chuyến) mà vẫn trả PNR → bug, fail cứng.
     * - Không xác định được chặng lỗi (itinerary lạ, khớp nhiều chặng, không còn chặng lỗi) → fail cứng, không đoán.
     * - Số hiệu chuyến của booking thành công khác chuyến đã chọn → lỗi soft.
     * `expectedFlightKeys`: tripIndex → khoá chuyến đã chọn (itineraryFlightKey), để kiểm số hiệu chuyến.
     */
    validateFailedOrder(
        response: ApiResponse<FO_MODELS.SuccessBooking>,
        request: FO_MODELS.FlightOrderRequest,
        legs: LegRef[],
        expectedFlightKeys: ReadonlyMap<number, string> = new Map(),
    ): { data: FO_MODELS.SuccessBooking; failedLegs: number[] } {
        // 400 / 408 trả data = null: không có booking nào
        if (response.data != null) this.validateSchema(response);
        const data: FO_MODELS.SuccessBooking = response.data ?? {};
        const bookings = data.bookings ?? [];
        const pnrs = bookings.map((b) => b.pnrNumber ?? '-').join(', ');

        if (bookings.length > 0 && request.flightOfferRequests.length === 1) {
            expect(
                bookings.length,
                `Order ${data.orderNumber ?? '-'} with one flight offer failed (${response.error?.code}) but returned PNR: ${pnrs}`,
            ).toBe(0);
        }

        const result = failedLegsOf(legs, bookings);
        if (!result.ok) {
            expect(result.ok, `Cannot determine failed leg from partial booking response: ${result.reason}`).toBe(true);
            return { data, failedLegs: [] };
        }
        expect(
            result.failed.length,
            `Cannot determine failed leg from partial booking response: every leg has a booking (${pnrs}) but status is ${response.status}`,
        ).toBeGreaterThan(0);

        for (const m of result.matched) {
            const expectedKey = expectedFlightKeys.get(m.tripIndex);
            if (!expectedKey) continue;
            expect
                .soft(
                    itineraryFlightKey(m.itinerary as Parameters<typeof itineraryFlightKey>[0]),
                    `${bookingTag(m.pnrNumber, m.bookingIndex)}: flight of trip ${m.tripIndex} differs from the selected offer`,
                )
                .toBe(expectedKey);
        }
        return { data, failedLegs: result.failed };
    }
}
