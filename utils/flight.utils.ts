// utils/flight.utils.ts
import type * as FS_MODELS from '../models/flight-search.model';
import type { SeatOffer, SeatOfferRequest, SeatOfferResponse } from '../models/seat-offer.model';
import type { AncillaryOffer, AncillaryOfferRequest, AncillaryOfferResponse } from '../models/ancillary-offer.model';
import type { Price } from '../models/confirm-price.model';
import type { SelectionCriteria, TripSelection } from '../models/flight-search.model';
import type { SeatSelection } from '../models/seat-offer.model';
import type * as CP_MODELS from '../models/confirm-price.model';
import { AncillarySelection } from '../models/ancillary-offer.model';
import type { FlightContext } from '../core/flight-context';
import type * as FO_MODELS from '../models/flight-order.model';

// =====================================================================
// CHUNG
// =====================================================================

/** "2026-12-28 10:30:00" -> mili giây. Giờ địa phương, không có múi giờ */
export const toMs = (s: string): number => new Date(s.replace(' ', 'T')).getTime();

/** "PT2H10M" -> 130 (phút) */
export const durationToMin = (d: string): number => {
    const m = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(d);
    return m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0;
};

export const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];

/** Làm tròn 2 chữ số để so sánh tiền, tránh lỗi số thực */
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Tổng price.total của một danh sách (fare, seat, ancillary) */
export const sumPrices = (items: { price?: Price }[]): number =>
    round2(items.reduce((s, x) => s + (x.price?.total ?? 0), 0));

// =====================================================================
// FLIGHT SEARCH
// =====================================================================

type OriginDestination = FS_MODELS.FlightSearchRequest['originDestinations'][number];
type FlightOffer = FS_MODELS.FlightSearchResponse;
type Itinerary = FlightOffer['itineraries'][number];

export function isItineraryMatch(itinerary: Itinerary, dest: OriginDestination): boolean {
    const segments = itinerary.segments;
    if (!segments?.length) return false;

    const first = segments[0];
    const last = segments[segments.length - 1];

    return (
        first.departure.iataCode === dest.originLocationCode &&
        last.arrival.iataCode === dest.destinationLocationCode &&
        first.departure.at.startsWith(dest.departureDate) // "2026-10-21 07:10:00" bắt đầu bằng "2026-10-21"
    );
}

export function findOffersForTrip(
    offers: FlightOffer[],
    dest: OriginDestination,
    criteria: SelectionCriteria = {},
): FlightOffer[] {
    const airline = criteria.airline?.trim();
    const provider = criteria.provider?.trim();

    return offers.filter(
        (offer) =>
            offer.itineraries?.some((it) => isItineraryMatch(it, dest)) &&
            (!airline || offer.selectedValidatingAirlineCode === airline) &&
            (!provider || offer.provider === provider),
    );
}

/**
 * Chọn offer đầu tiên khớp cho từng chặng.
 * criteriaPerTrip[i] áp dụng cho originDestinations[i]. Chặng không tìm thấy -> undefined.
 */
export function selectOffers(
    offers: FlightOffer[],
    request: FS_MODELS.FlightSearchRequest,
    criteriaPerTrip: SelectionCriteria[] = [],
): (TripSelection | undefined)[] {
    return request.originDestinations.map((dest, index) => {
        const offer = findOffersForTrip(offers, dest, criteriaPerTrip[index])[0];
        if (!offer) return undefined;

        return {
            tripIndex: index + 1,
            flightOfferId: offer.flightOfferId,
            sessionKey: offer.sessionKey,
            fareOptionId: offer.fareOptions?.[0]?.fareOptionId ?? '',
            airline: offer.selectedValidatingAirlineCode ?? '',
            provider: offer.provider,
        };
    });
}

/** Dựng FlightOfferIdentification dùng chung cho seat và ancillary */
function toOfferIdentification(trip: TripSelection) {
    return {
        sessionKey: trip.sessionKey,
        flightOfferId: trip.flightOfferId,
        fareOptionId: trip.fareOptionId,
    };
}

// =====================================================================
// SEAT OFFER
// =====================================================================

/** Mã ghế trống theo model: F = khả dụng, O/null = không khả dụng */
export const AVAILABLE_SEAT_STATUS = 'F';
export const KNOWN_SEAT_TYPES = ['EE', 'LR', 'BB', 'BF', 'OW', 'NE', 'WI', 'NO', 'IIF', 'AS'];
export const KNOWN_SEAT_STATUS = ['O', 'F'];

/** Ghế trống và đủ thông tin để chọn ở API sau */
export type SelectableSeat = SeatOffer & {
    rowNumber: number;
    columnId: string;
    segmentId: string;
    itineraryId: string;
};

export function isAvailableSeat(seat: SeatOffer): boolean {
    return String(seat.statusCode) === AVAILABLE_SEAT_STATUS;
}

export function isSelectableSeat(seat: SeatOffer): seat is SelectableSeat {
    return (
        isAvailableSeat(seat) &&
        seat.rowNumber !== undefined &&
        !!seat.columnId &&
        !!seat.segmentId &&
        !!seat.itineraryId
    );
}

export function allSeatOffers(data: SeatOfferResponse): SeatOffer[] {
    return (data.cabinCompartments ?? []).flatMap((c) => c.seatOffers ?? []);
}

/** Ghế trống, theo đúng thứ tự trong response (giống Postman) */
export function collectSelectableSeats(data: SeatOfferResponse): SelectableSeat[] {
    return allSeatOffers(data).filter(isSelectableSeat);
}

export function pickSeats(seats: SelectableSeat[], count: number, start: number): SeatSelection[] {
    return seats.slice(start, start + count).map((s, i) => ({
        seatIndex: i + 1,
        itineraryId: s.itineraryId,
        segmentId: s.segmentId,
        rowNumber: s.rowNumber,
        columnId: s.columnId,
    }));
}

export function buildSeatOfferRequest(trip: TripSelection, airline?: string): SeatOfferRequest {
    return {
        airline: airline ?? trip.airline,
        flightOfferIdentification: toOfferIdentification(trip),
    };
}

const SEATS_PER_CASE = 3; // >= số hành khách lớn nhất của một case, cộng dự phòng

export function pickSeatsForCase(
  allSeats: { code: string; available: boolean }[],
  caseIndex: number,
  passengers: number,
): string[] {
  // Sort theo code trên TOÀN BỘ ghế (kể cả ghế đã bị chọn) để lát ổn định
  const sorted = [...allSeats].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

  const start = caseIndex * SEATS_PER_CASE;
  const slice = sorted.slice(start, start + SEATS_PER_CASE);
  const free = slice.filter((s) => s.available).map((s) => s.code);

  if (free.length < passengers) {
    throw new Error(`Case #${caseIndex}: lát ghế không đủ (cần ${passengers}, còn ${free.length}). Tăng SEATS_PER_CASE hoặc đổi offer.`);
  }
  return free.slice(0, passengers);
}

// =====================================================================
// ANCILLARY OFFER
// =====================================================================

export const ANCILLARY_CATEGORY = {
    BAGGAGE: 'BAGGAGE',
    MEAL: 'MEAL',
} as const;

/** Lọc thêm khi cần chọn đúng hành khách / chặng. Mặc định không lọc, giống Postman */
export interface AncillaryFilter {
    travelerType?: string;
    itineraryId?: string;
    segmentId?: string;
}

/** Offer đủ thông tin để mua ở confirm price */
export type SelectableAncillary = AncillaryOffer & { id: string; itineraryId: string; category: NonNullable<AncillaryOffer['category']> };

export function isSelectableAncillary(offer: AncillaryOffer): offer is SelectableAncillary {
    return !!offer.id?.trim() && !!offer.itineraryId?.trim() && !!offer.category;
}

export function pickAncillaries(offers: SelectableAncillary[], count: number): AncillarySelection[] {
    return offers.slice(0, count).map((o) => ({
        id: o.id,
        category: String(o.category),
        itineraryId: o.itineraryId,
        segmentId: o.segmentId,
    }));
}

/** Lấy offer theo category, giữ đúng thứ tự trong response (giống Postman) */
export function collectByCategory(
    data: AncillaryOfferResponse,
    category: string,
    filter: AncillaryFilter = {},
): SelectableAncillary[] {
    return (data.ancillaryOffers ?? [])
        .filter((o) => String(o.category) === category)
        .filter((o) => !filter.travelerType || String(o.travelerType) === filter.travelerType)
        .filter((o) => !filter.itineraryId || o.itineraryId === filter.itineraryId)
        .filter((o) => !filter.segmentId || o.segmentId === filter.segmentId)
        .filter(isSelectableAncillary);
}

export function pickIds(offers: SelectableAncillary[], count: number): string[] {
    return offers.slice(0, count).map((o) => o.id);
}

export function buildAncillaryOfferRequest(trip: TripSelection, airline?: string): AncillaryOfferRequest {
    return {
        airline: airline ?? trip.airline,
        flightOfferIdentification: toOfferIdentification(trip),
    };
}
// =====================================================================
// CONFIRM PRICE
// =====================================================================

export interface ConfirmPriceBuildOptions {
    travelers: CP_MODELS.Traveler[];
    contact: CP_MODELS.Contact;

    /** Mặc định true: đưa ghế đã lưu trong context vào request */
    includeSeats?: boolean;
    /** Mặc định true: đưa dịch vụ đã lưu trong context vào request */
    includeAncillaries?: boolean;

    /**
     * travelerId cho từng ghế theo thứ tự (ghế 1 -> phần tử 1...).
     * Mặc định theo thứ tự travelers.
     */
    seatTravelerIds?: string[];
    /**
     * travelerId cho từng dịch vụ, theo category, theo thứ tự trong category đó.
     * Mặc định chia vòng tròn (round-robin) theo thứ tự travelers.
     */
    ancillaryTravelerIds?: Record<string, string[]>;

    extendSessionTtl?: boolean;
    splitFlight?: boolean;
}

/**
 * Dựng ConfirmPriceRequest từ những gì đã lưu trong FlightContext (search, seat, ancillary).
 * Các chặng cùng flightOfferId + sessionKey + fareOptionId (ví dụ khứ hồi) được gộp thành một flightOfferRequest.
 */
export function buildConfirmPriceRequest(
    context: FlightContext,
    options: ConfirmPriceBuildOptions,
): CP_MODELS.ConfirmPriceRequest {
    const { travelers, contact, includeSeats = true, includeAncillaries = true } = options;

    if (travelers.length === 0) throw new Error('buildConfirmPriceRequest: travelers đang rỗng');

    const trips = context.all();
    if (trips.length === 0) throw new Error('buildConfirmPriceRequest: context chưa có chuyến bay nào, hãy search và lưu trước');

    const travelerIds = travelers.map((t) => t.id);
    const groups = new Map<string, CP_MODELS.FlightOfferRequest>();

    for (const trip of trips) {
        const groupKey = `${trip.sessionKey}|${trip.flightOfferId}|${trip.fareOptionId}`;
        let fo = groups.get(groupKey);
        if (!fo) {
            fo = {
                flightOfferId: trip.flightOfferId,
                sessionKey: trip.sessionKey,
                fareOptionId: trip.fareOptionId,
            };
            groups.set(groupKey, fo);
        }

        // ---------- Ghế ----------
        const seats = includeSeats ? context.getSeats(trip.tripIndex) : [];
        if (seats.length > 0) {
            const ids = options.seatTravelerIds ?? travelerIds;
            if (seats.length > ids.length) {
                throw new Error(
                    `Chặng ${trip.tripIndex}: có ${seats.length} ghế nhưng chỉ có ${ids.length} travelerId để gán`,
                );
            }

            const seatSessionKey = context.getSeatSessionKey(trip.tripIndex);
            const seatRequests: CP_MODELS.SeatOfferRequest[] = seats.map((s, i) => ({
                seatSessionKey,
                rowNumber: s.rowNumber,
                columnId: s.columnId,
                travelerId: ids[i],
                itineraryId: s.itineraryId,
                segmentId: s.segmentId,
            }));
            fo.seatOfferRequests = [...(fo.seatOfferRequests ?? []), ...seatRequests];
        }

        // ---------- Dịch vụ ----------
        const items = includeAncillaries ? context.getAncillaryItems(trip.tripIndex) : [];
        if (items.length > 0) {
            const ancillarySessionKey = context.getAncillarySessionKey(trip.tripIndex);
            const counters = new Map<string, number>();

            const ancillaryRequests: CP_MODELS.AncillaryOfferRequest[] = items.map((item) => {
                const n = counters.get(item.category) ?? 0;
                counters.set(item.category, n + 1);

                const ids = options.ancillaryTravelerIds?.[item.category] ?? travelerIds;
                return {
                    ancillarySessionKey,
                    id: item.id,
                    category: item.category as CP_MODELS.AncillaryOfferRequest['category'],
                    travelerId: ids[n % ids.length],
                    itineraryId: item.itineraryId,
                };
            });
            fo.ancillaryOfferRequests = [...(fo.ancillaryOfferRequests ?? []), ...ancillaryRequests];
        }
    }

    return {
        flightOfferRequests: [...groups.values()],
        travelers,
        contact,
        ...(options.extendSessionTtl !== undefined && { extendSessionTtl: options.extendSessionTtl }),
        ...(options.splitFlight !== undefined && { splitFlight: options.splitFlight }),
    };
}

// =====================================================================
// BOOKING CREATE
// =====================================================================

/** FlightTicket trong model là object tự do, định nghĩa phần cần dùng để có kiểu */
export interface TicketView {
    ticketNumber?: string;
    travelerId?: string;
    price?: { total?: number };
}

export const asTicket = (t: FO_MODELS.FlightTicket): TicketView => t as TicketView;

export interface FlightOrderBuildOptions extends ConfirmPriceBuildOptions {
    issueTicket?: boolean;
    showTicketFace?: boolean;
}

/** Dựng FlightOrderRequest từ request đã confirm price. confirmPrice lấy từ kết quả confirm đã lưu */
export function buildFlightOrderRequest(
    context: FlightContext,
    confirmRequest: CP_MODELS.ConfirmPriceRequest,
    options: { issueTicket?: boolean; showTicketFace?: boolean } = {},
): FO_MODELS.FlightOrderRequest {
    const { flightOfferRequests, travelers, contact, extendSessionTtl, splitFlight } = confirmRequest;

    return {
        flightOfferRequests,
        confirmPrice: {
            totalAmount: context.getTotalPrice(),
            currency: context.getCurrency(),
        },
        travelers,
        contact,
        ...(options.issueTicket !== undefined && { issueTicket: options.issueTicket }),
        ...(options.showTicketFace !== undefined && { showTicketFace: options.showTicketFace }),
        ...(extendSessionTtl !== undefined && { extendSessionTtl }),
        ...(splitFlight !== undefined && { splitFlight }),
    };
}