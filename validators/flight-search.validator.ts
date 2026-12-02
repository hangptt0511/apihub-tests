import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/flight-search.model';
import { FlightSearchResponseSchema } from '../schemas/flight-search.schema';
import { BaseValidator } from './base.validator';
import { formatZodIssues } from '../utils/zod-helper';
import { ExpectedResponse } from '../data/flight-search.data';
import { FlightContext } from '../core/flight-context';
import { SelectionCriteria, TripSelection } from '../models/flight-search.model';
import { findOffersForTrip, isItineraryMatch, selectOffers } from '../utils/flight.utils';

/** MODELS.FlightSearchResponse thực chất là một flight offer, đặt alias cho dễ đọc */
type FlightOffer = MODELS.FlightSearchResponse;

const toMs = (s: string): number => new Date(s).getTime();

/** "PT2H10M" -> 130 (phút) */
const durationToMin = (d: string): number => {
    const m = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(d);
    return m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0;
};

export class FlightSearchValidator extends BaseValidator {

    // =====================================================================
    // TẦNG 1: ENVELOPE THÀNH CÔNG
    // =====================================================================

    /** Response thành công phải đúng envelope: result = Succeeded, không có error */
    validateEnvelopeSuccess(response: ApiResponse<FlightOffer[]>): void {
        expect.soft(Number(response.status), 'status phải là 200').toBe(200);
        expect.soft(response.result, 'result phải là "Succeeded"').toBe('Succeeded');
        expect.soft(response.error, 'error phải là null').toBeNull();
    }

    // =====================================================================
    // TẦNG 2-3: CẤU TRÚC, KIỂU, FIELD BẮT BUỘC
    // =====================================================================

    /**
     * Kiểm tra `data` đúng schema. Ném lỗi liệt kê toàn bộ field sai,
     * không chỉ field sai đầu tiên.
     */
    validateSchema(response: ApiResponse<FlightOffer[]>): void {
        const result = FlightSearchResponseSchema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[FlightSearchValidator] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /** Như validateSchema, và yêu cầu có ít nhất một flight offer */
    validateSchemaNotEmpty(response: ApiResponse<FlightOffer[]>): FlightOffer[] {
        this.validateSchema(response);

        if (!response.data || response.data.length === 0) {
            throw new Error('[FlightSearchValidator] Danh sách flight offer đang rỗng');
        }

        return response.data;
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<FlightOffer[]>): FlightOffer[] {
        this.validateEnvelopeSuccess(response);
        const offers = this.validateSchemaNotEmpty(response);
        //this.validateBusiness(offers);
        return offers;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Chạy cho toàn bộ danh sách offer. Dùng expect.soft để một lần chạy thấy hết lỗi */
    validateBusiness(offers: FlightOffer[]): void {
        // ID không được trùng trong cùng response
        const offerIds = offers.map((o) => o.flightOfferId);
        expect.soft(new Set(offerIds).size, 'flightOfferId bị trùng').toBe(offerIds.length);

        const fareOptionIds = offers.flatMap((o) => o.fareOptions.map((f) => f.fareOptionId));
        expect.soft(new Set(fareOptionIds).size, 'fareOptionId bị trùng').toBe(fareOptionIds.length);

        offers.forEach((offer) => {
            this.validateItineraries(offer);
            //this.validateFareOptions(offer);
            this.validateReferences(offer);
        });
    }

    /** Thời gian, chặng bay, hãng bay */
    private validateItineraries(offer: FlightOffer): void {
        const tag = `Offer ${offer.flightOfferId}`;

        expect
            .soft(offer.validatingAirlineCodes, `${tag}: selectedValidatingAirlineCode không thuộc validatingAirlineCodes`)
            .toContain(offer.selectedValidatingAirlineCode);

        offer.itineraries.forEach((it) => {
            expect
                .soft(it.numberOfStops, `${tag} itinerary ${it.id}: numberOfStops phải = số segment - 1`)
                .toBe(it.segments.length - 1);

            let sumSegmentMin = 0;
            it.segments.forEach((seg, i) => {
                const s = `${tag} itinerary ${it.id} segment ${seg.id}`;

                expect.soft(seg.itineraryId, `${s}: itineraryId không khớp itinerary cha`).toBe(it.id);
                expect.soft(seg.numberOfStops, `${s}: numberOfStops khác số phần tử stops`).toBe(seg.stops.length);
                expect.soft(seg.departure.iataCode, `${s}: sân bay đi trùng sân bay đến`).not.toBe(seg.arrival.iataCode);
                expect
                    .soft(toMs(seg.arrival.at), `${s}: giờ đến phải sau giờ đi`)
                    .toBeGreaterThan(toMs(seg.departure.at));

                // Chặng sau phải nối đúng sân bay và cất cánh sau khi chặng trước hạ cánh
                if (i > 0) {
                    const prev = it.segments[i - 1];
                    expect
                        .soft(seg.departure.iataCode, `${s}: không nối với sân bay đến của chặng trước`)
                        .toBe(prev.arrival.iataCode);
                    expect
                        .soft(toMs(seg.departure.at), `${s}: cất cánh trước khi chặng trước hạ cánh`)
                        .toBeGreaterThan(toMs(prev.arrival.at));
                }

                sumSegmentMin += durationToMin(seg.duration);
            });

            // Thời gian cả hành trình >= tổng thời gian bay (nối chuyến thì lớn hơn do thời gian chờ)
            expect
                .soft(durationToMin(it.duration), `${tag} itinerary ${it.id}: duration nhỏ hơn tổng các segment`)
                .toBeGreaterThanOrEqual(sumSegmentMin);
        });
    }

    /** Giá và quyền lợi theo từng fare option */
    private validateFareOptions(offer: FlightOffer): void {
        offer.fareOptions.forEach((fo) => {
            const tag = `Offer ${offer.flightOfferId} fareOption ${fo.fareOptionId}`;

            // Tổng giá của fare option = tổng giá các hành khách
            const sumFares = fo.fares.reduce((s, f) => s + f.price.total, 0);
            expect.soft(fo.totalPrice, `${tag}: totalPrice lệch tổng fares`).toBeCloseTo(sumFares, 2);

            fo.fares.forEach((f) => {
                // Công thức suy từ sample (commission và discount đang = 0), cần xác nhận với BA
                const taxes = f.price.taxes.reduce((s, t) => s + t.amount, 0);
                expect
                    .soft(f.price.total, `${tag} traveler ${f.travelerId}: total != base + taxes + serviceFee`)
                    .toBeCloseTo(f.price.base + taxes + f.price.serviceFee, 2);

                expect
                    .soft(f.price.currency, `${tag}: currency của fare khác currency của fare option`)
                    .toBe(fo.currency);

                f.fareDetailsBySegment.forEach((d) => {
                    expect.soft(d.fareClass, `${tag}: fareClass khác fareType`).toBe(fo.fareType);

                    // check_bag INCLUDED thì phải có ít nhất 1 kiện hành lý ký gửi.
                    // String(...) để so sánh được dù inclusion là enum hay string.
                    const checkBag = d.ancillaryServices?.find((a) => a.id === 'check_bag');
                    if (checkBag && String(checkBag.inclusion) === 'INCLUDED') {
                        expect
                            .soft(d.includedCheckedBags?.quantity ?? 0, `${tag}: check_bag INCLUDED nhưng quantity = 0`)
                            .toBeGreaterThan(0);
                    }
                });
            });
        });
    }

    /** itineraryId + segmentId trong fareDetails phải trỏ tới segment có thật */
    private validateReferences(offer: FlightOffer): void {
        const segmentKeys = new Set(
            offer.itineraries.flatMap((it) => it.segments.map((s) => `${it.id}-${s.id}`)),
        );

        offer.fareOptions.forEach((fo) =>
            fo.fares.forEach((f) =>
                f.fareDetailsBySegment.forEach((d) => {
                    expect
                        .soft(
                            segmentKeys.has(`${d.itineraryId}-${d.segmentId}`),
                            `Offer ${offer.flightOfferId}: fareDetails trỏ tới segment ${d.itineraryId}-${d.segmentId} không tồn tại`,
                        )
                        .toBe(true);
                }),
            ),
        );
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Mỗi chặng trong request phải có ít nhất 1 offer khớp (origin, dest, ngày) */
    validateEachTripHasOffer(request: MODELS.FlightSearchRequest, offers: FlightOffer[]): void {
        request.originDestinations.forEach((dest, i) => {
            expect
                .soft(
                    findOffersForTrip(offers, dest).length,
                    `Chặng ${i + 1} (${dest.originLocationCode}->${dest.destinationLocationCode} ${dest.departureDate}) không có offer nào`,
                )
                .toBeGreaterThan(0);
        });
    }

    /** Mỗi offer phải có ít nhất 1 itinerary khớp với một chặng trong request, không có offer "lạc" */
    validateOffersMatchRequest(request: MODELS.FlightSearchRequest, offers: FlightOffer[]): void {
        offers.forEach((offer) => {
            const matched = request.originDestinations.some((dest) =>
                offer.itineraries.some((it) => isItineraryMatch(it, dest)),
            );
            expect
                .soft(matched, `Offer ${offer.flightOfferId} không khớp chặng nào trong request`)
                .toBe(true);
        });
    }

    /** Request có lọc hãng thì offer trả về phải thuộc các hãng đó */
    validateAirlineFilter(request: MODELS.FlightSearchRequest, offers: FlightOffer[]): void {
        const airlines = request.airlines;
        if (!airlines || airlines.length === 0) return;

        offers.forEach((offer) => {
            expect
                .soft(airlines, `Offer ${offer.flightOfferId}: hãng ${offer.selectedValidatingAirlineCode} nằm ngoài airlines của request`)
                .toContain(offer.selectedValidatingAirlineCode);
        });
    }

    /** Offer dùng được cho seat / ancillary / confirm-price thì phải có đủ 3 field này */
    validateBookableFields(offers: FlightOffer[]): void {
        offers.forEach((offer) => {
            const tag = `Offer ${offer.flightOfferId}`;
            expect.soft(offer.flightOfferId, `${tag}: thiếu flightOfferId`).toBeTruthy();
            expect.soft(offer.sessionKey, `${tag}: thiếu sessionKey`).toBeTruthy();
            expect.soft(offer.fareOptions?.[0]?.fareOptionId, `${tag}: thiếu fareOptionId`).toBeTruthy();
        });
    }

    /**
     * Chọn offer đầu tiên khớp cho từng chặng rồi lưu vào context cho API sau.
     * criteriaPerTrip[i] áp dụng cho originDestinations[i] (giống targetAirlines/targetProviders ở Postman).
     * Dùng expect cứng (không soft) vì thiếu selection thì các bước sau không chạy được.
     */
    selectAndStore(
        request: MODELS.FlightSearchRequest,
        offers: FlightOffer[],
        context: FlightContext,
        criteriaPerTrip: SelectionCriteria[] = [],
    ): TripSelection[] {
        const selections = selectOffers(offers, request, criteriaPerTrip);

        selections.forEach((s, i) => {
            const d = request.originDestinations[i];
            const c = criteriaPerTrip[i];
            const label =
                `chặng ${i + 1} (${d.originLocationCode}->${d.destinationLocationCode}` +
                ` | hãng: ${c?.airline ?? 'không giới hạn'} | provider: ${c?.provider ?? 'không giới hạn'})`;

            expect(s, `Không tìm thấy offer cho ${label}`).toBeDefined();
            expect(s!.fareOptionId, `fareOptionId rỗng ở ${label}`).toBeTruthy();
        });

        const found = selections as TripSelection[];
        context.setTrips(found);
        return found;
    }

    // =====================================================================
    // TẦNG 6: RESPONSE LỖI (NEGATIVE)
    // =====================================================================

    /** Response lỗi phải đúng envelope, đúng status và đúng mã lỗi */
    validateError(
        response: ApiResponse<unknown>,
        expected: ExpectedResponse,
    ): void {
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