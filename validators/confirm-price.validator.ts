import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as CP_MODELS from '../models/confirm-price.model';
import { ConfirmPriceResponseSchema } from '../schemas/confirm-price.schema';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { ConfirmedQuotation } from '../models/confirm-price.model';
import { fareComponentsOf, fareTotalOf, offerKeyOf, sumPrices, type TripCandidate } from '../utils/flight.utils';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { expectPriceListsMatch } from './price-match.validator';
import { TravelerType } from '../models/enums';

type Quotation = CP_MODELS.QuotationResponse;

const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** So sánh id/số/chữ không phụ thuộc kiểu (4 và "4"), không phân biệt hoa thường, bỏ khoảng trắng */
export const same = (a: unknown, b: unknown): boolean =>
    a != null && b != null && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * Lấy một phần tử response khớp request và đánh dấu đã dùng.
 * Ưu tiên đúng itineraryId; nếu không có thì lấy itineraryId nhỏ nhất ≥ itineraryId của request,
 * vì response ConfirmPrice đánh số itinerary liên tục qua các chặng (chặng về "1" thành "2").
 */
export const takeMatch = <T extends { itineraryId?: unknown }>(
    candidates: T[],
    used: Set<T>,
    requestItineraryId: unknown,
): T | undefined => {
    const free = candidates.filter((c) => !used.has(c));
    const picked =
        free.find((c) => same(c.itineraryId, requestItineraryId)) ??
        free
            .filter((c) => Number(c.itineraryId) >= Number(requestItineraryId))
            .sort((a, b) => Number(a.itineraryId) - Number(b.itineraryId))[0];
    if (picked) used.add(picked);
    return picked;
};

export class ConfirmPriceValidator extends BaseValidator<Quotation[]> {
    protected readonly name = 'ConfirmPriceValidator';
    protected readonly schema = ConfirmPriceResponseSchema;

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<Quotation[]>): Quotation[] {
        this.validateEnvelopeSuccess(response);
        const quotes = this.validateSchemaNotEmpty(response);
        this.validateBusiness(quotes);
        return quotes;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(quotes: Quotation[]): void {
        quotes.forEach((q, i) => {
            const tag = `Quotation ${i + 1}`;

            expect.soft(q.errorCode ?? null, `${tag}: errorCode must be empty`).toBeNull();
            expect.soft(q.sessionKey?.trim(), `${tag}: missing sessionKey`).toBeTruthy();

            const info = q.flightInfo;
            expect.soft(info, `${tag}: missing flightInfo`).toBeDefined();
            if (!info) return;

            expect.soft(info.totalPrice, `${tag}: totalPrice must be > 0`).toBeGreaterThan(0);
            expect.soft(info.currency?.trim(), `${tag}: missing currency`).toBeTruthy();

            if (info.selectedValidatingAirlineCode) {
                expect
                    .soft(info.validatingAirlineCodes, `${tag}: selectedValidatingAirlineCode is not in validatingAirlineCodes`)
                    .toContain(info.selectedValidatingAirlineCode);
            }

            const fares = info.fares ?? [];
            const seats = info.seats ?? [];
            const ancillaries = info.ancillaries ?? [];

            expect.soft(fares.length, `${tag}: fares is empty`).toBeGreaterThan(0);

            fares.forEach((f) => {
                const ft = `${tag} Fare of traveler ${f.travelerId}`;
                expect.soft(f.travelerId?.trim(), `${ft}: missing travelerId`).toBeTruthy();
                // Em bé có thể được miễn phí (price.total = 0): không kiểm > 0
                if (String(f.travelerType) !== TravelerType.INFANT) {
                    expect.soft(f.price?.total, `${ft}: price.total must be > 0`).toBeGreaterThan(0);
                }
                if (f.price?.currency) {
                    expect.soft(f.price.currency, `${ft}: currency differs from flightInfo currency`).toBe(info.currency);
                }
                // price.total = base + taxes + serviceFee - commission - discount
                expect
                    .soft(
                        round2(f.price?.total ?? 0),
                        `${ft}: price.total differs from base + taxes + serviceFee - commission - discount (${fareTotalOf(f.price)}; ${fareComponentsOf(f.price)})`,
                    )
                    .toBeCloseTo(fareTotalOf(f.price), 2);
            });

            // Ghế và dịch vụ phải gắn với một hành khách cụ thể
            seats.forEach((s) =>
                expect.soft(s.travelerId?.trim(), `${tag} seat ${s.name ?? s.rowNumber}: missing travelerId`).toBeTruthy(),
            );
            ancillaries.forEach((a) =>
                expect.soft(a.travelerId?.trim(), `${tag} ancillary ${a.category} ${a.name}: missing travelerId`).toBeTruthy(),
            );

            // totalPrice = Σ fares.total + ghế + dịch vụ (phí, hoa hồng, giảm giá đã nằm trong fares.total)
            const expectedTotal = round2(sumPrices(fares) + sumPrices(seats) + sumPrices(ancillaries));
            expect
                .soft(info.totalPrice ?? 0, `${tag}: totalPrice differs from fares + seats + ancillaries (${expectedTotal})`)
                .toBeCloseTo(expectedTotal, 2);
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Hành khách, ghế và dịch vụ trong response phải khớp với những gì đã gửi trong request */
    validateMatchesRequest(request: CP_MODELS.ConfirmPriceRequest, quotes: Quotation[]): void {
        const infos = quotes.map((q) => q.flightInfo).filter((i): i is CP_MODELS.FlightInfo => !!i);
        const fares = infos.flatMap((i) => i.fares ?? []);

        // --- Hành khách ---
        const travelerById = new Map(request.travelers.map((t) => [t.id, t]));

        fares.forEach((f) => {
            const t = f.travelerId ? travelerById.get(f.travelerId) : undefined;
            expect.soft(t, `Fare references traveler ${f.travelerId} not in request`).toBeDefined();
            if (t && f.travelerType) {
                expect
                    .soft(String(f.travelerType), `Traveler ${t.id}: travelerType in response differs from request`)
                    .toBe(String(t.travelerType));
            }
        });

        request.travelers.forEach((t) => {
            expect
                .soft(fares.some((f) => f.travelerId === t.id), `Traveler ${t.id} has no fare in response`)
                .toBe(true);
        });

        // --- Ghế và dịch vụ đã chọn ---
        // Mỗi flightOfferRequest đối chiếu với quote cùng vị trí, để chặng đi và chặng về không lẫn nhau
        // (hai chặng có thể trùng traveler, itinerary và segment). Nếu số quote khác số request thì gộp hết.
        const pairByIndex = quotes.length === request.flightOfferRequests.length;
        const infosOf = (index: number): CP_MODELS.FlightInfo[] =>
            (pairByIndex ? [quotes[index]] : quotes)
                .map((q) => q.flightInfo)
                .filter((i): i is CP_MODELS.FlightInfo => !!i);

        const usedSeats = new Set<NonNullable<CP_MODELS.FlightInfo['seats']>[number]>();
        const usedAncillaries = new Set<NonNullable<CP_MODELS.FlightInfo['ancillaries']>[number]>();

        request.flightOfferRequests.forEach((fo, index) => {
            const offerInfos = infosOf(index);
            const seats = offerInfos.flatMap((i) => i.seats ?? []);
            const ancillaries = offerInfos.flatMap((i) => i.ancillaries ?? []);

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
                        .join(', ') || 'no seats';
                expect
                    .soft(
                        found,
                        `Trip ${index + 1}: seat ${req.rowNumber}${req.columnId} (traveler ${req.travelerId}, segment ${req.itineraryId}-${req.segmentId}) not found in response. Seats of this traveler in response: ${actual}`,
                    )
                    .toBeDefined();
            });

            // Request chỉ có id, response không trả lại id nên đối chiếu theo category + traveler (+ itinerary)
            (fo.ancillaryOfferRequests ?? []).forEach((req) => {
                const candidates = ancillaries.filter(
                    (a) => same(a.category, req.category) && same(a.travelerId, req.travelerId),
                );
                const found = takeMatch(candidates, usedAncillaries, req.itineraryId);
                expect
                    .soft(
                        found,
                        `Trip ${index + 1}: ancillary ${req.category} id ${req.id} (traveler ${req.travelerId}, itinerary ${req.itineraryId}) not found in response`,
                    )
                    .toBeDefined();
            });
        });
    }

    /**
     * Giá không đổi so với Search (specs/price-match.md mục 4.2): mỗi quotation so với fareOption đã chọn
     * của offer tương ứng. `trips`: chuyến đã chọn theo thứ tự gửi Confirm price; offer gộp nhiều chặng gộp
     * thành một (giống buildConfirmPriceRequest). Số quotation khác số offer thì so cả lượt.
     */
    validatePricesMatchSearch(trips: TripCandidate[], quotes: Quotation[]): void {
        const offers: { key: string; tripIndexes: number[]; price: TripCandidate['price'] }[] = [];
        for (const trip of trips) {
            const key = offerKeyOf(trip);
            const existing = offers.find((o) => o.key === key);
            if (existing) existing.tripIndexes.push(trip.tripIndex);
            else offers.push({ key, tripIndexes: [trip.tripIndex], price: trip.price });
        }
        const tripsOf = (i: number): string => offers[i]?.tripIndexes.join('+') ?? '-';

        expectPriceListsMatch(
            'confirm',
            quotes.map((q, i) => ({ tag: `Quotation ${i + 1} (trip ${tripsOf(i)})`, price: snapshotOfFlightInfos(q.flightInfo) })),
            'search',
            offers.map((o, i) => ({ tag: `trip ${tripsOf(i)}`, price: o.price })),
            'All quotations',
        );
    }

    /** Booking bị tách PNR thì giá có thể cao hơn, dùng khi test cần giữ nguyên một PNR */
    validateNoSplitBooking(quotes: Quotation[]): void {
        quotes.forEach((q, i) => {
            expect.soft(q.splitBookingReason ?? null, `Quotation ${i + 1}: booking was split into multiple PNRs`).toBeNull();
        });
    }

    /**
     * Lưu totalPrice và sessionKey của từng quotation vào context.
     * Dùng expect cứng vì thiếu totalPrice thì các bước sau (đối chiếu giá, book) không chạy được.
     */
    selectAndStore(quotes: Quotation[], context: FlightContext): ConfirmedQuotation[] {
        const stored: ConfirmedQuotation[] = quotes.map((q, i) => {
            const total = q.flightInfo?.totalPrice;
            expect(total, `Quotation ${i + 1}: missing flightInfo.totalPrice`).toBeDefined();

            return {
                quotationIndex: i + 1,
                sessionKey: q.sessionKey,
                totalPrice: total!,
                price: snapshotOfFlightInfos(q.flightInfo),
                currency: q.flightInfo?.currency,
            };
        });

        context.setQuotations(stored);
        return stored;
    }

    /** Lỗi ở mức quotation (envelope vẫn Succeeded nhưng success = false, ví dụ 430 searchKeyNotFound) */
    validateQuotationFailure(quote: Quotation, expected: { errorCode: number; errorKey?: string }): void {
        expect.soft(quote.errorCode, 'errorCode mismatch').toBe(expected.errorCode);
        if (expected.errorKey) {
            expect.soft(quote.errorKey, 'errorKey mismatch').toBe(expected.errorKey);
        }
        expect.soft(quote.flightInfo ?? null, 'flightInfo must be empty on error').toBeNull();
    }
}
