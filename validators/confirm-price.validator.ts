// validators/confirm-price.validator.ts
import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as CP_MODELS from '../models/confirm-price.model';
import { ConfirmPriceResponseSchema } from '../schemas/confirm-price.schema';
import { BaseValidator } from './base.validator';
import { formatZodIssues } from '../utils/zod-helper';
import { ExpectedResponse } from '../data/flight-search.data';
import { FlightContext } from '../core/flight-context';
import { ConfirmedQuotation } from '../models/confirm-price.model';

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

export class ConfirmPriceValidator extends BaseValidator {

    // =====================================================================
    // TẦNG 1: ENVELOPE THÀNH CÔNG
    // =====================================================================

    validateEnvelopeSuccess(response: ApiResponse<Quotation[]>): void {
        expect.soft(Number(response.status), 'status phải là 200').toBe(200);
        expect.soft(response.result, 'result phải là "Succeeded"').toBe('Succeeded');
        expect.soft(response.error, 'error phải là null').toBeNull();
    }

    // =====================================================================
    // TẦNG 2-3: CẤU TRÚC, KIỂU, FIELD BẮT BUỘC
    // =====================================================================

    validateSchema(response: ApiResponse<Quotation[]>): void {
        const result = ConfirmPriceResponseSchema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[ConfirmPriceValidator] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /** Như validateSchema, và yêu cầu có ít nhất một quotation */
    validateSchemaNotEmpty(response: ApiResponse<Quotation[]>): Quotation[] {
        this.validateSchema(response);

        if (!response.data || response.data.length === 0) {
            throw new Error('[ConfirmPriceValidator] Danh sách quotation đang rỗng');
        }

        return response.data;
    }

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

            expect.soft(q.errorCode ?? null, `${tag}: errorCode phải rỗng`).toBeNull();
            expect.soft(q.sessionKey?.trim(), `${tag}: thiếu sessionKey`).toBeTruthy();

            const info = q.flightInfo;
            expect.soft(info, `${tag}: thiếu flightInfo`).toBeDefined();
            if (!info) return;

            expect.soft(info.totalPrice, `${tag}: totalPrice phải > 0`).toBeGreaterThan(0);
            expect.soft(info.currency?.trim(), `${tag}: thiếu currency`).toBeTruthy();

            if (info.selectedValidatingAirlineCode) {
                expect
                    .soft(info.validatingAirlineCodes, `${tag}: selectedValidatingAirlineCode không thuộc validatingAirlineCodes`)
                    .toContain(info.selectedValidatingAirlineCode);
            }

            const fares = info.fares ?? [];
            const seats = info.seats ?? [];
            const ancillaries = info.ancillaries ?? [];

            expect.soft(fares.length, `${tag}: fares đang rỗng`).toBeGreaterThan(0);

            fares.forEach((f) => {
                const ft = `${tag} fare của traveler ${f.travelerId}`;
                expect.soft(f.travelerId?.trim(), `${ft}: thiếu travelerId`).toBeTruthy();
                expect.soft(f.price?.total, `${ft}: price.total phải > 0`).toBeGreaterThan(0);
                if (f.price?.currency) {
                    expect.soft(f.price.currency, `${ft}: currency khác currency của flightInfo`).toBe(info.currency);
                }
            });

            // Ghế và dịch vụ phải gắn với một hành khách cụ thể
            seats.forEach((s) =>
                expect.soft(s.travelerId?.trim(), `${tag} ghế ${s.name ?? s.rowNumber}: thiếu travelerId`).toBeTruthy(),
            );
            ancillaries.forEach((a) =>
                expect.soft(a.travelerId?.trim(), `${tag} ancillary ${a.category} ${a.name}: thiếu travelerId`).toBeTruthy(),
            );

            // totalPrice = tổng fares + ghế + dịch vụ (giả định, xác nhận với BA)
            const sum = (items: { price?: CP_MODELS.Price }[]) =>
                items.reduce((s, x) => s + (x.price?.total ?? 0), 0);
            const expectedTotal = round2(sum(fares) + sum(seats) + sum(ancillaries));
            expect
                .soft(info.totalPrice ?? 0, `${tag}: totalPrice lệch tổng fares + seats + ancillaries (${expectedTotal})`)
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
            expect.soft(t, `Fare trỏ tới traveler ${f.travelerId} không có trong request`).toBeDefined();
            if (t && f.travelerType) {
                expect
                    .soft(String(f.travelerType), `Traveler ${t.id}: travelerType trong response khác request`)
                    .toBe(String(t.travelerType));
            }
        });

        request.travelers.forEach((t) => {
            expect
                .soft(fares.some((f) => f.travelerId === t.id), `Traveler ${t.id} không có fare nào trong response`)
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
                        .join(', ') || 'không có ghế nào';
                expect
                    .soft(
                        found,
                        `Chặng ${index + 1}: ghế ${req.rowNumber}${req.columnId} (traveler ${req.travelerId}, segment ${req.itineraryId}-${req.segmentId}) không có trong response. Ghế của traveler này trong response: ${actual}`,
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
                        `Chặng ${index + 1}: ancillary ${req.category} id ${req.id} (traveler ${req.travelerId}, itinerary ${req.itineraryId}) không có trong response`,
                    )
                    .toBeDefined();
            });
        });
    }

    /** Booking bị tách PNR thì giá có thể cao hơn, dùng khi test cần giữ nguyên một PNR */
    validateNoSplitBooking(quotes: Quotation[]): void {
        quotes.forEach((q, i) => {
            expect.soft(q.splitBookingReason ?? null, `Quotation ${i + 1}: booking bị tách PNR`).toBeNull();
        });
    }

    /**
     * Lưu totalPrice và sessionKey của từng quotation vào context.
     * Dùng expect cứng vì thiếu totalPrice thì các bước sau (đối chiếu giá, book) không chạy được.
     */
    selectAndStore(quotes: Quotation[], context: FlightContext): ConfirmedQuotation[] {
        const stored: ConfirmedQuotation[] = quotes.map((q, i) => {
            const total = q.flightInfo?.totalPrice;
            expect(total, `Quotation ${i + 1}: thiếu flightInfo.totalPrice`).toBeDefined();

            return {
                quotationIndex: i + 1,
                sessionKey: q.sessionKey,
                totalPrice: total!,
                currency: q.flightInfo?.currency,
            };
        });

        context.setQuotations(stored);
        return stored;
    }

    // =====================================================================
    // TẦNG 6: RESPONSE LỖI (NEGATIVE)
    // =====================================================================

    /** Lỗi ở mức envelope (request sai, không có quyền...) */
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

    /** Lỗi ở mức quotation (envelope vẫn Succeeded nhưng success = false, ví dụ 430 searchKeyNotFound) */
    validateQuotationFailure(quote: Quotation, expected: { errorCode: number; errorKey?: string }): void {
        expect.soft(quote.errorCode, 'errorCode không khớp').toBe(expected.errorCode);
        if (expected.errorKey) {
            expect.soft(quote.errorKey, 'errorKey không khớp').toBe(expected.errorKey);
        }
        expect.soft(quote.flightInfo ?? null, 'flightInfo phải rỗng khi lỗi').toBeNull();
    }
}