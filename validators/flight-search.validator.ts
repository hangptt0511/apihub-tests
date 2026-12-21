import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/flight-search.model';
import { FlightOfferSchema, FlightSearchResponseSchema } from '../schemas/flight-search.schema';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { SelectionCriteria, TripSelection } from '../models/flight-search.model';
import {
    fareTotalMismatchMessage,
    fareTotalOf,
    findOffersForTrip,
    isItineraryMatch,
    priceMismatchMessage,
    round2,
    selectOfferCandidates,
    selectOffers,
    type FareFilter,
    type TripCandidate,
} from '../utils/flight.utils';
import type { Price } from '../models/confirm-price.model';
import { TravelerType } from '../models/enums';

/** MODELS.FlightSearchResponse thực chất là một flight offer, đặt alias cho dễ đọc */
type FlightOffer = MODELS.FlightSearchResponse;

const toMs = (s: string): number => new Date(s).getTime();

/** Điều kiện isNdc, feature cần hỗ trợ và hãng đã loại cho message "No offer found", không lọc thì bỏ trống */
const ndcText = (c?: SelectionCriteria): string =>
    (c?.isNdc == null ? '' : ` | isNdc: ${c.isNdc}`) +
    (c?.features?.length ? ` | features: ${c.features.join(', ')}` : '') +
    (c?.excludeAirlines?.size ? ` | excluded airlines: ${[...c.excludeAirlines].join(', ')}` : '');

/** "PT2H10M" -> 130 (phút) */
const durationToMin = (d: string): number => {
    const m = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(d);
    return m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0;
};

export class FlightSearchValidator extends BaseValidator<FlightOffer[]> {
    protected readonly name: string = 'FlightSearchValidator';
    protected readonly schema = FlightSearchResponseSchema;

    /**
     * Envelope + danh sách offer không rỗng. Không kiểm schema ở đây: Search trả rất nhiều offer,
     * flow chỉ kiểm offer đã chọn (validateSelectedOfferSchema). Cần kiểm cả danh sách thì gọi validateSchema.
     */
    validateAll(response: ApiResponse<FlightOffer[]>): FlightOffer[] {
        this.validateEnvelopeSuccess(response);
        const offers = response.data;
        if (!Array.isArray(offers)) {
            throw new Error(`[${this.name}] data must be an array`);
        }
        if (offers.length === 0) {
            throw new Error(`[${this.name}] data is empty`);
        }
        //this.validateBusiness(offers);
        return offers;
    }

    /** Schema của riêng offer đã chọn, ném lỗi liệt kê mọi field sai. Gọi trước khi dùng offer cho bước sau */
    validateSelectedOfferSchema({ tripIndex, flightOfferId, offer }: TripCandidate): void {
        this.validateItemsSchema(FlightOfferSchema, [{ label: `Trip ${tripIndex} offer ${flightOfferId}`, data: offer }]);
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Chạy cho toàn bộ danh sách offer. Dùng expect.soft để một lần chạy thấy hết lỗi */
    validateBusiness(offers: FlightOffer[]): void {
        // ID không được trùng trong cùng response
        const offerIds = offers.map((o) => o.flightOfferId);
        expect.soft(new Set(offerIds).size, 'Duplicate flightOfferId').toBe(offerIds.length);

        const fareOptionIds = offers.flatMap((o) => o.fareOptions.map((f) => f.fareOptionId));
        expect.soft(new Set(fareOptionIds).size, 'Duplicate fareOptionId').toBe(fareOptionIds.length);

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
            .soft(offer.validatingAirlineCodes, `${tag}: selectedValidatingAirlineCode is not in validatingAirlineCodes`)
            .toContain(offer.selectedValidatingAirlineCode);

        offer.itineraries.forEach((it) => {
            expect
                .soft(it.numberOfStops, `${tag} itinerary ${it.id}: numberOfStops must equal segment count - 1`)
                .toBe(it.segments.length - 1);

            let sumSegmentMin = 0;
            it.segments.forEach((seg, i) => {
                const s = `${tag} itinerary ${it.id} segment ${seg.id}`;

                expect.soft(seg.itineraryId, `${s}: itineraryId does not match parent itinerary`).toBe(it.id);
                expect.soft(seg.numberOfStops, `${s}: numberOfStops differs from stops length`).toBe(seg.stops.length);
                expect.soft(seg.departure.iataCode, `${s}: departure airport equals arrival airport`).not.toBe(seg.arrival.iataCode);
                expect
                    .soft(toMs(seg.arrival.at), `${s}: arrival time must be after departure time`)
                    .toBeGreaterThan(toMs(seg.departure.at));

                // Chặng sau phải nối đúng sân bay và cất cánh sau khi chặng trước hạ cánh
                if (i > 0) {
                    const prev = it.segments[i - 1];
                    expect
                        .soft(seg.departure.iataCode, `${s}: does not connect to previous segment arrival airport`)
                        .toBe(prev.arrival.iataCode);
                    expect
                        .soft(toMs(seg.departure.at), `${s}: departs before previous segment arrives`)
                        .toBeGreaterThan(toMs(prev.arrival.at));
                }

                sumSegmentMin += durationToMin(seg.duration);
            });

            // Thời gian cả hành trình >= tổng thời gian bay (nối chuyến thì lớn hơn do thời gian chờ)
            expect
                .soft(durationToMin(it.duration), `${tag} itinerary ${it.id}: duration is less than sum of segments`)
                .toBeGreaterThanOrEqual(sumSegmentMin);
        });
    }

    /** Giá và quyền lợi theo từng fare option */
    private validateFareOptions(offer: FlightOffer): void {
        offer.fareOptions.forEach((fo) => {
            const tag = `Offer ${offer.flightOfferId} fareOption ${fo.fareOptionId}`;

            // Tổng giá của fare option = tổng giá các hành khách
            const sumFares = fo.fares.reduce((s, f) => s + f.price.total, 0);
            expect.soft(fo.totalPrice, `${tag}: totalPrice differs from sum of fares`).toBeCloseTo(sumFares, 2);

            fo.fares.forEach((f) => {
                // Công thức suy từ sample (commission và discount đang = 0), cần xác nhận với BA
                const taxes = f.price.taxes.reduce((s, t) => s + t.amount, 0);
                expect
                    .soft(f.price.total, `${tag} traveler ${f.travelerId}: total != base + taxes + serviceFee`)
                    .toBeCloseTo(f.price.base + taxes + f.price.serviceFee, 2);

                expect
                    .soft(f.price.currency, `${tag}: fare currency differs from fare option currency`)
                    .toBe(fo.currency);

                f.fareDetailsBySegment.forEach((d) => {
                    expect.soft(d.fareClass, `${tag}: fareClass differs from fareType`).toBe(fo.fareType);

                    // check_bag INCLUDED thì phải có ít nhất 1 kiện hành lý ký gửi.
                    // String(...) để so sánh được dù inclusion là enum hay string.
                    const checkBag = d.ancillaryServices?.find((a) => a.id === 'check_bag');
                    if (checkBag && String(checkBag.inclusion) === 'INCLUDED') {
                        expect
                            .soft(d.includedCheckedBags?.quantity ?? 0, `${tag}: check_bag INCLUDED but quantity = 0`)
                            .toBeGreaterThan(0);
                    }
                });
            });
        });
    }

    /**
     * Công thức giá của fareOption đã chọn (specs/price-match.md mục 2.2, 4.1), cùng công thức với Confirm price:
     * từng fare price.total = base + taxes + serviceFee - commission - discount (không phải INFANT thì > 0),
     * totalPrice = Σ fares.price.total (mỗi loại khách một fare, không nhân số khách).
     * Chỉ kiểm fareOption đã chọn; validateFareOptions (mọi fareOption) vẫn tắt.
     */
    validateSelectedFareOption(candidate: TripCandidate): void {
        const fo = candidate.fareOption;
        const tag = `Offer ${candidate.flightOfferId} fareOption`;
        expect.soft(fo, `${tag}: selected fareOption ${candidate.fareOptionId} not found`).toBeDefined();
        if (!fo) return;

        const fares = fo.fares ?? [];
        expect.soft(fares.length, `${tag}: fares is empty`).toBeGreaterThan(0);

        fares.forEach((f) => {
            const ft = `${tag} fares.travelerId (${f.travelerId})`;
            const price = f.price as unknown as Price;
            // Em bé có thể được miễn phí (price.total = 0): không kiểm > 0
            if (String(f.travelerType) !== TravelerType.INFANT) {
                expect.soft(f.price?.total, `${ft}: price.total must be > 0`).toBeGreaterThan(0);
            }
            expect
                .soft(
                    round2(f.price?.total ?? 0),
                    fareTotalMismatchMessage(ft, price, false),
                )
                .toBeCloseTo(fareTotalOf(price), 2);
        });

        const sumFares = round2(fares.reduce((s, f) => s + (f.price?.total ?? 0), 0));
        expect.soft(fo.totalPrice, `${tag}: totalPrice must be > 0`).toBeGreaterThan(0);
        expect
            .soft(round2(fo.totalPrice ?? 0), priceMismatchMessage(`${tag} totalPrice`, round2(fo.totalPrice ?? 0), 'fares', sumFares))
            .toBeCloseTo(sumFares, 2);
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
                            `Offer ${offer.flightOfferId}: fareDetails references non-existent segment ${d.itineraryId}-${d.segmentId}`,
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
                    `Trip ${i + 1} (${dest.originLocationCode}->${dest.destinationLocationCode} ${dest.departureDate}) has no offer`,
                )
                .toBeGreaterThan(0);
        });
    }

    /** Mỗi offer phải có ít nhất 1 itinerary khớp với một chặng trong request, không có offer "lạc" */
    validateOffersMatchRequest(request: MODELS.FlightSearchRequest, offers: FlightOffer[]): void {
        offers.forEach((offer) => {
            const matched = request.originDestinations.some((dest) =>
                offer.itineraries?.some((it) => isItineraryMatch(it, dest)),
            );
            expect
                .soft(matched, `Offer ${offer.flightOfferId} does not match any trip in request`)
                .toBe(true);
        });
    }

    /** Request có lọc hãng thì offer trả về phải thuộc các hãng đó */
    validateAirlineFilter(request: MODELS.FlightSearchRequest, offers: FlightOffer[]): void {
        const airlines = request.airlines;
        if (!airlines || airlines.length === 0) return;

        offers.forEach((offer) => {
            expect
                .soft(airlines, `Offer ${offer.flightOfferId}: airline ${offer.selectedValidatingAirlineCode} is not in request airlines`)
                .toContain(offer.selectedValidatingAirlineCode);
        });
    }

    /** Offer dùng được cho seat / ancillary / confirm-price thì phải có đủ 3 field này */
    validateBookableFields(offers: FlightOffer[]): void {
        offers.forEach((offer) => {
            const tag = `Offer ${offer.flightOfferId}`;
            expect.soft(offer.flightOfferId, `${tag}: missing flightOfferId`).toBeTruthy();
            expect.soft(offer.sessionKey, `${tag}: missing sessionKey`).toBeTruthy();
            expect.soft(offer.fareOptions?.[0]?.fareOptionId, `${tag}: missing fareOptionId`).toBeTruthy();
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
                `trip ${i + 1} (${d.originLocationCode}->${d.destinationLocationCode}` +
                ` | airline: ${c?.airline ?? 'any'} | provider: ${c?.provider ?? 'any'}${ndcText(c)})`;

            expect(s, `No offer found for ${label}`).toBeDefined();
            expect(s!.fareOptionId, `Empty fareOptionId at ${label}`).toBeTruthy();
        });

        const found = selections as TripSelection[];
        context.setTrips(found);
        return found;
    }

    // ---------------------------------------------------------------------
    // Chọn có retry (specs/flows/booking.md mục 10): tách "có dữ liệu không" khỏi assert
    // ---------------------------------------------------------------------

    /** Search thành công nhưng không có offer nào (data = []): thiếu dữ liệu, không phải lỗi API */
    hasNoOffers(response: ApiResponse<FlightOffer[]>): boolean {
        return (
            Number(response.status) === 200 &&
            response.result === 'Succeeded' &&
            Array.isArray(response.data) &&
            response.data.length === 0
        );
    }

    /**
     * Ứng viên của từng chặng, không assert: chặng không còn ứng viên thì mảng rỗng, flow quyết định retry.
     * `exclude`: khoá chuyến (offerFlightKey) đã thất bại ở lượt trước.
     * `acceptFare`: chỉ nhận fareOption thoả điều kiện (ví dụ hạng vé đổi được), offer không có fareOption nào thoả thì bỏ.
     */
    selectCandidates(
        request: Pick<MODELS.FlightSearchRequest, 'originDestinations'>,
        offers: FlightOffer[],
        options: { criteriaPerTrip?: SelectionCriteria[]; tripIndexes?: number[]; exclude?: ReadonlySet<string>; acceptFare?: FareFilter; max: number },
    ): TripCandidate[][] {
        return selectOfferCandidates(offers, request, options);
    }

    /**
     * Mọi chặng phải còn ít nhất một ứng viên (expect cứng). Dùng ở lượt cuối để fail với message rõ;
     * `attemptsNote`: tóm tắt các lượt đã thử (tiếng Anh), ví dụ "after 3 attempts (dates: +0, +1, +3)".
     */
    validateHasCandidates(
        request: Pick<MODELS.FlightSearchRequest, 'originDestinations'>,
        candidates: TripCandidate[][],
        criteriaPerTrip: SelectionCriteria[] = [],
        attemptsNote = '',
    ): void {
        candidates.forEach((list, i) => {
            const d = request.originDestinations[i];
            const c = criteriaPerTrip[i];
            const label =
                `trip ${list[0]?.tripIndex ?? i + 1} (${d.originLocationCode}->${d.destinationLocationCode} ${d.departureDate}` +
                ` | airline: ${c?.airline ?? 'any'} | provider: ${c?.provider ?? 'any'}${ndcText(c)})`;
            expect(list.length, `No offer found for ${label}${attemptsNote ? ` ${attemptsNote}` : ''}`).toBeGreaterThan(0);
        });
    }

    /** Lưu chuyến đã chọn của các chặng vào context (ghi đè chặng cùng tripIndex) */
    storeTrips(selections: TripSelection[], context: FlightContext): void {
        selections.forEach((s) => {
            expect(s.fareOptionId, `Empty fareOptionId at trip ${s.tripIndex}`).toBeTruthy();
        });
        context.setTrips(selections);
    }
}
