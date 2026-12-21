// utils/exchange.util.ts
import type { BookingRetrieveRequest, BookingRetrieveResponse } from '../models/booking-retrieve.model';
import type {
    PricingExchangeIssueBookingRequest,
    PricingExchangeIssueBookingResponse,
    SegmentIdentifier,
} from '../models/exchange-issue-booking.model';
import type { FlightSearchByPnrRequest } from '../models/flight-search-by-pnr.model';
import type { FareOption } from '../models/flight-search.model';
import { ITINERARY_EXCHANGE_AIRLINES, type ExchangeScope } from '../models/enums';
import { EXCHANGE_FARE_CLASSES } from '../data/fare-class.data';
import type { NewFareClass } from '../data/booking.data';
import { bookingTag, itineraryFlightKey, round2, same, toArray, type FareFilter, type TripCandidate } from './flight.utils';

/** Phần của segment trong response Retrieve cần để đổi vé (model để segments là object tự do) */
interface BookedSegment {
    id?: string;
    itineraryId?: string;
    carrierCode?: string;
    flightNumber?: string;
    departure?: { iataCode?: string; at?: string };
    arrival?: { iataCode?: string };
}

/** Phần cần đổi của một booking: cả itinerary cuối hoặc riêng segment cuối (ExchangeScope) */
export interface ExchangeTarget {
    originLocationCode: string;
    destinationLocationCode: string;
    /** Ngày bay hiện tại, YYYY-MM-DD */
    departureDate: string;
    scope: ExchangeScope;
    /** Id của các segment cần đổi trong booking, theo thứ tự bay (scope 'segment' chỉ có 1) */
    segments: SegmentIdentifier[];
    /** Số hiệu + giờ đi của các segment cần đổi (itineraryFlightKey) */
    flightKey: string;
    /** Chỉ đổi một phần hành trình nối chuyến: giá trong booking là của cả hành trình, không phải riêng phần cần đổi */
    isPartial: boolean;
    /** Hạng đặt chỗ hiện tại của các segment cần đổi, ví dụ ['E'] */
    fareClasses: string[];
}

/** Số tiền trong response có thể là chuỗi hoặc số; thiếu, rỗng hoặc không phải số thì thành NaN */
export const amountOf = (value: unknown): number => (String(value ?? '').trim() === '' ? NaN : Number(value));

/** Tổng phí đổi vé = tổng fares[].changePrice.fee; có fare thiếu phí thì thành NaN */
export const exchangeFeeOf = (pricing: PricingExchangeIssueBookingResponse): number =>
    round2((pricing.fares ?? []).reduce((sum, f) => sum + amountOf(f.changePrice?.fee), 0));

/** Tổng tiền phải trả khi đổi vé = tổng fares[].changePrice.amountDue; có fare thiếu thì thành NaN */
export const exchangeAmountDueOf = (pricing: PricingExchangeIssueBookingResponse): number =>
    round2((pricing.fares ?? []).reduce((sum, f) => sum + amountOf(f.changePrice?.amountDue), 0));

const fareClassRuleOf = (airline: string, fareClass: string) =>
    EXCHANGE_FARE_CLASSES[airline]?.[fareClass.trim().toUpperCase()];

/** Vé hạng này được đổi (upgrade_allowed = 1). Hãng không có rule thì luôn được */
export const isExchangeableClass = (airline: string, fareClass: string): boolean =>
    !EXCHANGE_FARE_CLASSES[airline] || (fareClassRuleOf(airline, fareClass)?.upgradeAllowed ?? false);

/** Đổi được từ hạng cũ sang hạng mới: hạng cũ được đổi và level cũ <= level mới. Hãng không có rule thì luôn được */
export function canExchangeClass(airline: string, from: string, to: string): boolean {
    if (!EXCHANGE_FARE_CLASSES[airline]) return true;
    const oldRule = fareClassRuleOf(airline, from);
    const newRule = fareClassRuleOf(airline, to);
    return !!oldRule?.upgradeAllowed && !!newRule && oldRule.level <= newRule.level;
}

const fareClassesOf = (fareOption: FareOption): string[] =>
    [...new Set((fareOption.fares ?? []).flatMap((f) => (f.fareDetailsBySegment ?? []).map((d) => d.fareClassCode)))];

/** Booking flow của exchange: chỉ đặt fareOption có mọi chặng thuộc hạng được đổi, để vé xuất ra đổi được */
const isExchangeableFare: FareFilter = (fareOption, airline) =>
    fareClassesOf(fareOption).every((c) => isExchangeableClass(airline, c));

/** Negative: fareOption có mọi chặng thuộc hạng không được đổi. Hãng không có rule hạng thì không có vé nào như vậy */
const isBlockedFare: FareFilter = (fareOption, airline) => {
    const classes = fareClassesOf(fareOption);
    return !!EXCHANGE_FARE_CLASSES[airline] && classes.length > 0
        && classes.every((c) => fareClassRuleOf(airline, c)?.upgradeAllowed === false);
};

/** Level của hạng trong EXCHANGE_FARE_CLASSES; hạng không có trong bảng thì undefined */
const fareClassLevelOf = (airline: string, fareClass: string): number | undefined =>
    fareClassRuleOf(airline, fareClass)?.level;

/** fareOption của chuyến nối: có itinerary gồm từ 2 segment */
const isConnectingFare = (fareOption: FareOption): boolean =>
    (fareOption.fares ?? []).some(({ fareDetailsBySegment: details }) =>
        details?.some((d) => details.some((other) => same(other.itineraryId, d.itineraryId) && !same(other.segmentId, d.segmentId))),
    );

/**
 * Điều kiện chọn vé lúc đặt của exchange flow: hạng đổi được; `blockedClassOnly`: ngược lại, chỉ đặt hạng không được đổi;
 * `connectingOnly`: chỉ đặt chuyến nối (từ 2 segment)
 */
export const exchangeBookingFareFilterOf = (
    { connectingOnly = false, blockedClassOnly = false }: { connectingOnly?: boolean; blockedClassOnly?: boolean } = {},
): FareFilter =>
    (fareOption, airline) =>
        (blockedClassOnly ? isBlockedFare(fareOption, airline) : isExchangeableFare(fareOption, airline))
        && (!connectingOnly || isConnectingFare(fareOption));

/** Phạm vi đổi vé mà hãng hỗ trợ (ITINERARY_EXCHANGE_AIRLINES) */
export const exchangeScopeOf = (airline: string): ExchangeScope =>
    ITINERARY_EXCHANGE_AIRLINES.includes(airline) ? 'itinerary' : 'segment';

/**
 * Chuyến mới theo hạng so với mọi hạng hiện tại của phần cần đổi:
 * 'notLower' (mặc định): hạng đổi được (canExchangeClass); 'higher': đổi được và level cao hơn hẳn;
 * 'lower' (negative): level thấp hơn hẳn; 'any' (negative hạng không được đổi): không lọc.
 * 'higher' / 'lower' chỉ dùng với hãng có rule hạng: hạng không có trong bảng thì không nhận.
 */
export const exchangeFareFilterOf = (
    airline: string,
    target: ExchangeTarget,
    newFareClass: NewFareClass | 'any' = 'notLower',
): FareFilter => (fareOption) => {
    if (newFareClass === 'any') return true;
    const pairs = target.fareClasses.flatMap((from) => fareClassesOf(fareOption).map((to) => ({ from, to })));
    if (pairs.length === 0) return false;
    return pairs.every(({ from, to }) => {
        if (newFareClass === 'notLower') return canExchangeClass(airline, from, to);
        const [oldLevel, newLevel] = [fareClassLevelOf(airline, from), fareClassLevelOf(airline, to)];
        if (oldLevel === undefined || newLevel === undefined) return false;
        return newFareClass === 'higher'
            ? canExchangeClass(airline, from, to) && newLevel > oldLevel
            : newLevel < oldLevel;
    });
};

/** Cộng `days` ngày vào ngày YYYY-MM-DD */
export const addDays = (date: string, days: number): string => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
};

/**
 * Phần cần đổi nằm ở cuối booking, để dời sang ngày sau vẫn đúng thứ tự với các chuyến trước:
 * scope 'itinerary' lấy mọi segment của itinerary cuối, scope 'segment' chỉ lấy segment cuối.
 * Retrieve thiếu thông tin hoặc vé thuộc hạng không được đổi (EXCHANGE_FARE_CLASSES) thì throw.
 * `blockedClassOnly` (negative): booking cố ý đặt hạng không được đổi, ngược lại: mọi hạng đều phải không được đổi.
 */
export function exchangeTargetOf(
    pnrNumber: string,
    airline: string,
    booking: BookingRetrieveResponse,
    scope: ExchangeScope = exchangeScopeOf(airline),
    blockedClassOnly = false,
): ExchangeTarget {
    const itineraries = toArray(booking.flightInfo).flatMap((info) => (info.itineraries ?? []).map((it) => ({ info, it })));
    const { info, it: itinerary } = itineraries[itineraries.length - 1] ?? {};
    const bookedSegments = (itinerary?.segments ?? []) as BookedSegment[];
    const targetSegments = scope === 'itinerary' ? bookedSegments : bookedSegments.slice(-1);
    const first = targetSegments[0];
    const last = targetSegments[targetSegments.length - 1];

    const originLocationCode = first?.departure?.iataCode;
    const destinationLocationCode = last?.arrival?.iataCode;
    const departureDate = first?.departure?.at?.slice(0, 10);
    if (!originLocationCode || !destinationLocationCode || !departureDate) {
        throw new Error(`[ExchangeFlow] ${bookingTag(pnrNumber)}: Retrieve returned no route or departure date, cannot search exchange offer`);
    }

    const segments = targetSegments.map((booked): SegmentIdentifier => {
        const itineraryId = booked.itineraryId ?? itinerary?.id;
        if (!itineraryId || !booked.id) {
            throw new Error(`[ExchangeFlow] ${bookingTag(pnrNumber)}: segment has no itineraryId or id, cannot build cancelSegments`);
        }
        return { itineraryId, segmentId: booked.id };
    });

    // Hạng của các segment cần đổi, chỉ tìm trong flightInfo chứa nó (flightInfo khác có thể trùng itineraryId)
    const codes = (info?.fares ?? [])
        .flatMap((f) => toArray(f.fareDetailsBySegment))
        .filter((d) => segments.some((s) => same(d.itineraryId, s.itineraryId) && same(d.segmentId, s.segmentId)))
        .map((d) => d.fareClassCode ?? '');
    const fareClasses = codes.length > 0 ? [...new Set(codes)] : [''];
    const blocked = fareClasses.filter((c) => !isExchangeableClass(airline, c) === !blockedClassOnly);
    if (blocked.length > 0) {
        throw new Error(
            `[ExchangeFlow] ${bookingTag(pnrNumber)}: fare class ${blocked.map((c) => c || '(missing)').join(', ')} of ${airline} is ${blockedClassOnly ? 'exchangeable, expected a non-exchangeable class' : 'not exchangeable'}`,
        );
    }

    return {
        originLocationCode,
        destinationLocationCode,
        departureDate,
        scope,
        segments,
        flightKey: itineraryFlightKey({ segments: targetSegments }),
        isPartial: targetSegments.length < bookedSegments.length,
        fareClasses,
    };
}

/**
 * Request tìm chuyến mới theo PNR cho phần cần đổi, ngày bay dời `shift` ngày.
 * Phần cần đổi có nhiều segment thì chỉ gửi itineraryId, vì request chỉ nhận một segmentId.
 */
export function buildSearchByPnrRequest(
    retrieveReq: BookingRetrieveRequest,
    target: ExchangeTarget,
    shift: number,
): FlightSearchByPnrRequest {
    const [{ itineraryId, segmentId }] = target.segments;
    return {
        airline: retrieveReq.airline,
        pnrNumber: retrieveReq.pnrNumber,
        originDestinations: [{
            id: '1',
            originLocationCode: target.originLocationCode,
            destinationLocationCode: target.destinationLocationCode,
            departureDate: addDays(target.departureDate, shift),
            itineraryId,
            ...(target.segments.length === 1 && { segmentId }),
        }],
    };
}

/** Các segment của hành trình mới trong offer (offer có thể gộp nhiều hành trình) */
const newSegmentsOf = (offer: TripCandidate) =>
    offer.offer.itineraries.find((it) => it.id === offer.itineraryId)?.segments ?? [];

/**
 * Request tính giá đổi vé (pricingKey rỗng; bước đổi vé gửi lại với khoá nhận được):
 * cancelSegments = mọi segment cần đổi của booking.
 * exchangeSegments = mỗi segment của itinerary mới trong offer một object, áp dụng cho mọi hãng
 * (chuyến nối 2 segment thì gửi 2), cùng flightOfferIdentification.
 */
export function buildPricingExchangeRequest(
    retrieveReq: BookingRetrieveRequest,
    target: ExchangeTarget,
    offer: TripCandidate,
): PricingExchangeIssueBookingRequest {
    const { itineraryId } = offer;
    const newSegments = newSegmentsOf(offer);
    if (!itineraryId || newSegments.length === 0) {
        throw new Error(
            `[ExchangeFlow] ${bookingTag(retrieveReq.pnrNumber)}: offer ${offer.flightOfferId} has no matching segment, cannot build exchangeSegments`,
        );
    }
    return {
        pnrNumber: retrieveReq.pnrNumber,
        airline: retrieveReq.airline,
        pricingKey: '',
        cancelSegments: target.segments,
        exchangeSegments: newSegments.map((segment) => ({
            itineraryId,
            segmentId: segment.id,
            flightOfferIdentification: {
                sessionKey: offer.sessionKey,
                flightOfferId: offer.flightOfferId,
                fareOptionId: offer.fareOptionId,
            },
        })),
    };
}
