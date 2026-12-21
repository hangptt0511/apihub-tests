import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as CP_MODELS from '../models/confirm-price.model';
import { ConfirmPriceResponseSchema } from '../schemas/confirm-price.schema';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { ConfirmedQuotation } from '../models/confirm-price.model';
import {
    expectedFlightsOf,
    fareTotalMismatchMessage,
    fareTotalOf,
    flightKeysOf,
    groupTripsByOffer,
    same,
    sumPrices,
    takeMatch,
    totalPriceMismatchMessage,
    tripIndexesOf,
    type TripCandidate,
} from '../utils/flight.utils';
import { snapshotOfOffer } from '../utils/offer.util';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { snapshotOfAddOns } from '../utils/add-on.util';
import { expectFlightListsMatch } from './flight-match.validator';
import { expectOffersMatch } from './offer-match.validator';
import { expectPriceListsMatch } from './price-match.validator';
import { expectSeatListsMatch } from './seat-match.validator';
import { CONFIRM_MISMATCH_WARN_PROVIDERS, TravelerType, type TripType } from '../models/enums';

type Quotation = CP_MODELS.QuotationResponse;

/** Mảng nhận cảnh báo khi mọi chuyến thuộc CONFIRM_MISMATCH_WARN_PROVIDERS; còn lại undefined (lệch là fail) */
const warningsFor = (trips: TripCandidate[]): string[] | undefined =>
    trips.length > 0 && trips.every((t) => CONFIRM_MISMATCH_WARN_PROVIDERS.includes(t.provider ?? '')) ? [] : undefined;

const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];

const round2 = (n: number): number => Math.round(n * 100) / 100;

export { same, takeMatch };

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
                const ft = `${tag} fares.travelerId (${f.travelerId})`;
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
                        fareTotalMismatchMessage(ft, f.price, false),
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
            const parts = { fares: sumPrices(fares), seats: sumPrices(seats), ancillaries: sumPrices(ancillaries) };
            expect
                .soft(info.totalPrice ?? 0, totalPriceMismatchMessage(tag, info.totalPrice ?? 0, parts, false))
                .toBeCloseTo(round2(parts.fares + parts.seats + parts.ancillaries), 2);
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Hành khách và dịch vụ trong response phải khớp với những gì đã gửi trong request (ghế: validateSeatsMatchRequest) */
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

        // --- Dịch vụ đã chọn ---
        // Mỗi flightOfferRequest đối chiếu với quote cùng vị trí, để chặng đi và chặng về không lẫn nhau
        // (hai chặng có thể trùng traveler, itinerary và segment). Nếu số quote khác số request thì gộp hết.
        const pairByIndex = quotes.length === request.flightOfferRequests.length;
        const infosOf = (index: number): CP_MODELS.FlightInfo[] =>
            (pairByIndex ? [quotes[index]] : quotes)
                .map((q) => q.flightInfo)
                .filter((i): i is CP_MODELS.FlightInfo => !!i);

        const usedAncillaries = new Set<NonNullable<CP_MODELS.FlightInfo['ancillaries']>[number]>();

        request.flightOfferRequests.forEach((fo, index) => {
            const offerInfos = infosOf(index);
            const ancillaries = offerInfos.flatMap((i) => i.ancillaries ?? []);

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
     * Ghế trong response đúng ghế đã chọn: đủ, không thừa, `name` khớp hàng + cột.
     * Số quotation = số flightOfferRequest thì so theo vị trí; khác thì so cả lượt.
     */
    validateSeatsMatchRequest(request: CP_MODELS.ConfirmPriceRequest, quotes: Quotation[]): void {
        expectSeatListsMatch(
            'confirm',
            quotes.map((q, i) => ({ tag: `Quotation ${i + 1}`, seats: q.flightInfo?.seats ?? [] })),
            request.flightOfferRequests.map((fo) => fo.seatOfferRequests ?? []),
            'All quotations',
        );
    }

    /**
     * Giá không đổi so với Search (specs/price-match.md mục 4.2): mỗi quotation so với fareOption đã chọn
     * của offer tương ứng. `trips`: chuyến đã chọn theo thứ tự gửi Confirm price; offer gộp nhiều chặng gộp
     * thành một (giống buildConfirmPriceRequest). Số quotation khác số offer thì so cả lượt.
     * Trả về cảnh báo: lệch giá với Search chỉ cảnh báo, không đánh fail (mọi hãng / provider).
     */
    validatePricesMatchSearch(trips: TripCandidate[], quotes: Quotation[]): string[] {
        const offers = groupTripsByOffer(trips);
        const warnings: string[] = [];
        const tripsOf = (i: number): string => tripIndexesOf(offers[i]);

        expectPriceListsMatch(
            quotes.map((q, i) => ({ tag: `Quotation ${i + 1} (trip ${tripsOf(i)})`, price: snapshotOfFlightInfos(q.flightInfo) })),
            'search',
            offers.map((o, i) => ({ tag: `trip ${tripsOf(i)}`, price: o[0].price })),
            'All quotations',
            { warnings },
        );
        return warnings;
    }

    /**
     * Chuyến bay không đổi so với Search: itinerary của mỗi quotation phải đúng các chặng đã chọn của offer tương ứng,
     * không thiếu, không thừa. So bằng khoá chuyến (số hiệu + giờ đi của từng segment), không so itinerary id
     * vì Confirm price đánh số lại. `trips` như validatePricesMatchSearch; số quotation khác số offer thì so cả lượt.
     */
    validateItinerariesMatchSearch(trips: TripCandidate[], quotes: Quotation[]): void {
        const offers = groupTripsByOffer(trips);
        expectFlightListsMatch(
            quotes.map((q, i) => ({ tag: `Quotation ${i + 1} (trip ${tripIndexesOf(offers[i])})`, keys: flightKeysOf(q.flightInfo) })),
            'search',
            offers.map(expectedFlightsOf),
            'All quotations',
        );
    }

    /**
     * Thông tin offer (ngoài giá) không đổi so với Search: hãng xuất vé, isNdc, chi tiết từng segment, hạng vé và
     * hành lý ký gửi miễn cước của từng hành khách. `trips` như validatePricesMatchSearch; số quotation khác số offer
     * (RT / MC cùng hãng gộp thành một quotation) thì so cả lượt.
     * Trả về cảnh báo: provider thuộc CONFIRM_MISMATCH_WARN_PROVIDERS thì lệch hãng khai thác, hành lý ký gửi không đánh fail.
     */
    validateOffersMatchSearch(trips: TripCandidate[], quotes: Quotation[]): string[] {
        const offers = groupTripsByOffer(trips);
        const warnings = warningsFor(trips);
        const expected = offers.map(([first]) => snapshotOfOffer(first.offer, first.fareOption?.fares));
        const actual = quotes.map((q) => snapshotOfOffer(q.flightInfo ?? {}, q.flightInfo?.fares));

        if (actual.length === expected.length) {
            actual.forEach((a, i) =>
                expectOffersMatch(`Quotation ${i + 1} (trip ${tripIndexesOf(offers[i])})`, [a], 'search', [expected[i]], warnings),
            );
            return warnings ?? [];
        }
        expectOffersMatch('All quotations', actual, 'search', expected, warnings);
        return warnings ?? [];
    }

    /**
     * tripType của mọi quotation bằng tripType đã gửi ở request Search (response Search không trả tripType).
     * Khứ hồi khác hãng (`multiProvider`, Search gửi RETURN) tách thành 2 PNR, mỗi quotation một chiều nên là ONE_WAY.
     */
    validateTripTypeMatchSearch(tripType: TripType, quotes: Quotation[], multiProvider = false): void {
        const expected: TripType = multiProvider && tripType === 'RETURN' ? 'ONE_WAY' : tripType;
        const source = expected === tripType ? 'search request' : 'multi provider split';
        quotes.forEach((q, i) => {
            const actual = q.flightInfo?.tripType;
            expect
                .soft(actual, `Quotation ${i + 1} tripType: (${actual ?? '-'}) != ${source} (${expected})`)
                .toBe(expected);
        });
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
                addOns: snapshotOfAddOns(q.flightInfo),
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
