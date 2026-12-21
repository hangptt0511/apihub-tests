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
import type * as BR_MODELS from '../models/booking-retrieve.model';
import type * as TI_MODELS from '../models/ticket-issue.model';
import { PENALTY_TAX_CODE, TravelerType, type SeatStatusCode, type SeatType } from '../models/enums';
import type { FareSnapshot, PriceSnapshot } from '../models/price.model';
import { snapshotOfFareOption } from './price.util';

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

/**
 * Tag booking trong message (specs/test-logging.md mục 5.7): `Booking (ABC123)`.
 * Thiếu PNR (chỉ ở Create booking) thì dùng thứ tự trong bookings[], từ 1: `Booking (#1)`.
 */
export const bookingTag = (pnrNumber: string | null | undefined, index?: number): string =>
    `Booking (${pnrNumber?.trim() || `#${index ?? '-'}`})`;

/** `(diff -10900)`: thực tế − kỳ vọng, luôn có dấu */
const diffText = (actual: number, expected: number): string => {
    const diff = round2(actual - expected);
    return `(diff ${diff >= 0 ? '+' : ''}${diff})`;
};

/**
 * Message so một giá với giá kỳ vọng (specs/test-logging.md mục 5.7). `tag` gồm cả tên trường, không ghi tên bước này
 * (hàng log đã có bước); `source` là nguồn kỳ vọng (bước trước hoặc công thức):
 * `<tag> flightInfo.totalPrice: (4236781) != confirm (4247681) (diff -10900)`. diff = thực tế − kỳ vọng, luôn có dấu.
 */
export const priceMismatchMessage = (tag: string, actual: number, source: string, expected: number): string =>
    `${tag}: (${round2(actual)}) != ${source} (${round2(expected)}) ${diffText(actual, expected)}`;

/** Tổng price.total của một danh sách (fare, seat, ancillary) */
export const sumPrices = (items: { price?: Price }[]): number =>
    round2(items.reduce((s, x) => s + (x.price?.total ?? 0), 0));

/** Tổng thuế của price: taxes là số hoặc mảng { amount } */
export const taxesOf = (price?: Price): number => {
    const taxes = price?.taxes;
    if (Array.isArray(taxes)) return round2(taxes.reduce((s, t) => s + (t?.amount ?? 0), 0));
    return round2(taxes ?? 0);
};

/** Phí đổi vé trong price.taxes (code PENALTY_TAX_CODE), không có thì là 0 */
export const penaltyOf = (price?: Price): number => {
    const taxes = price?.taxes;
    if (!Array.isArray(taxes)) return 0;
    return round2(taxes.filter((t) => t?.code === PENALTY_TAX_CODE).reduce((s, t) => s + (t.amount ?? 0), 0));
};

/** Giá fare suy từ thành phần: base + taxes + serviceFee - commission - discount (thiếu thành phần tính là 0) */
export const fareTotalOf = (price?: Price): number =>
    round2(
        (price?.base ?? 0) +
            taxesOf(price) +
            (price?.serviceFee ?? 0) -
            (price?.commission ?? 0) -
            (price?.discount ?? 0),
    );

/**
 * Message khi giá fare không bằng tổng thành phần (fareTotalOf), kèm giá trị từng thành phần; '-' = response không có:
 * `<tag>: price.total (-1) != base (0) + taxes (0) + serviceFee (1) - commission (0) - discount (0) = (1) (diff -2)`
 */
export const fareTotalMismatchMessage = (tag: string, price?: Price, detailed = true): string =>
    detailed
        ? `${tag}: price.total (${price?.total ?? '-'}) != base (${price?.base ?? '-'}) + taxes (${taxesOf(price)}) ` +
          `+ serviceFee (${price?.serviceFee ?? '-'}) - commission (${price?.commission ?? '-'}) - discount (${price?.discount ?? '-'}) = (${fareTotalOf(price)}) ` +
          diffText(price?.total ?? 0, fareTotalOf(price))
        : // Dạng ngắn (bước khác Create booking / Retrieve, specs/price-match.md mục 3.2a)
          `${tag}: price.total (${price?.total ?? '-'}) != base + taxes + serviceFee - commission - discount (${fareTotalOf(price)}) ` +
          diffText(price?.total ?? 0, fareTotalOf(price));

/**
 * Message khi flightInfo.totalPrice không bằng fares + ghế + dịch vụ:
 * `<tag>: flightInfo.totalPrice (0) != fares (-1) + seats (0) + ancillaries (0) = (-1) (diff +1)`
 */
export const totalPriceMismatchMessage = (
    tag: string,
    actual: number,
    parts: { fares: number; seats: number; ancillaries: number },
    detailed = true,
): string => {
    const expected = round2(parts.fares + parts.seats + parts.ancillaries);
    if (!detailed) {
        return `${tag}: flightInfo.totalPrice (${round2(actual)}) != fares + seats + ancillaries (${expected}) ${diffText(actual, expected)}`;
    }
    return (
        `${tag}: flightInfo.totalPrice (${round2(actual)}) != ` +
        `fares (${parts.fares}) + seats (${parts.seats}) + ancillaries (${parts.ancillaries}) = (${expected}) ${diffText(actual, expected)}`
    );
};

/** Phần giá in trong message so totalPrice giữa hai bước */
export interface TotalPriceParts {
    totalPrice: number;
    fares: number;
    seats: number;
    ancillaries: number;
}

const partsText = (p: TotalPriceParts): string =>
    `(${round2(p.totalPrice)}) = fares (${round2(p.fares)}) + seats (${round2(p.seats)}) + ancillaries (${round2(p.ancillaries)})`;

/** `(total) = base (…) + taxes (…) + serviceFee (…) - commission (…) - discount (…)`; không có thành phần thì chỉ `(total)` */
const farePartsText = (f: FareSnapshot): string => {
    const p = f.parts;
    if (!p) return `(${round2(f.total)})`;
    return (
        `(${round2(f.total)}) = base (${p.base}) + taxes (${p.taxes}) + serviceFee (${p.serviceFee}) ` +
        `- commission (${p.commission}) - discount (${p.discount})`
    );
};

/**
 * Message so price.total một fare với bước trước, in thành phần cả hai bên (specs/price-match.md mục 3.2 dòng 3):
 * `<tag> fares.travelerId (1): fares.total (1) = base (0) + taxes (0) + serviceFee (1) - commission (0) - discount (0) != confirm (3099025) = base (…) + … (diff -3099024)`
 */
export const fareStepMismatchMessage = (
    tag: string,
    actual: FareSnapshot,
    source: string,
    expected: FareSnapshot,
    detailed = true,
): string => {
    const text = (f: FareSnapshot): string => (detailed ? farePartsText(f) : `(${round2(f.total)})`);
    return `${tag}: fares.total ${text(actual)} != ${source} ${text(expected)} ${diffText(actual.total, expected.total)}`;
};

/**
 * Message so flightInfo.totalPrice với bước trước, in thành phần cả hai bên (specs/price-match.md mục 3.2 dòng 4a):
 * `<tag> flightInfo.totalPrice: (6895001) = fares (6256001) + seats (0) + ancillaries (639000) != confirm (6895002) = fares (…) + seats (…) + ancillaries (…) (diff -1)`
 */
export const totalPriceStepMismatchMessage = (
    tag: string,
    actual: TotalPriceParts,
    source: string,
    expected: TotalPriceParts,
    detailed = true,
): string => {
    const text = (p: TotalPriceParts): string => (detailed ? partsText(p) : `(${round2(p.totalPrice)})`);
    return `${tag} flightInfo.totalPrice: ${text(actual)} != ${source} ${text(expected)} ${diffText(actual.totalPrice, expected.totalPrice)}`;
};

/**
 * Message so giá vé với Search (specs/price-match.md mục 3.2 dòng 4b):
 * `<tag> flightInfo.totalPrice (6895001) - seats (0) - ancillaries (639000) = (6256001) != search fareOption.totalPrice (6256000) (diff +1)`
 */
export const fareFromTotalMismatchMessage = (
    tag: string,
    actual: TotalPriceParts,
    source: string,
    expectedFareTotal: number,
    detailed = true,
): string => {
    const tail = `!= ${source} fareOption.totalPrice (${round2(expectedFareTotal)}) ${diffText(actual.fares, expectedFareTotal)}`;
    if (!detailed) return `${tag} flightInfo.totalPrice - seats - ancillaries: (${round2(actual.fares)}) ${tail}`;
    return (
        `${tag} flightInfo.totalPrice (${round2(actual.totalPrice)}) - seats (${round2(actual.seats)}) - ancillaries (${round2(actual.ancillaries)}) ` +
        `= (${round2(actual.fares)}) ${tail}`
    );
};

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
        first.departure?.iataCode === dest.originLocationCode &&
        last.arrival?.iataCode === dest.destinationLocationCode &&
        !!first.departure?.at?.startsWith(dest.departureDate) // "2026-10-21 07:10:00" bắt đầu bằng "2026-10-21"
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
            (!provider || offer.provider === provider) &&
            (criteria.isNdc == null || offer.isNdc === criteria.isNdc) &&
            !criteria.excludeAirlines?.has(offer.selectedValidatingAirlineCode ?? '') &&
            // Provider hỗ trợ ghế / dịch vụ tuỳ hãng (1G): chỉ giữ offer của hãng + NDC hỗ trợ đủ feature scenario cần
            (!criteria.supportsFeatures || criteria.supportsFeatures(offer.selectedValidatingAirlineCode ?? '', offer.isNdc === true)),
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

/**
 * Khoá chuyến bay của offer cho một chặng: số hiệu + giờ đi của từng segment, ví dụ `VU113@2026-12-27T20:00`.
 * flightOfferId đổi theo mỗi lần search nên không dùng để loại chuyến đã thất bại giữa các lần search.
 */
export function offerFlightKey(offer: FlightOffer, dest: OriginDestination): string {
    const itinerary = offer.itineraries?.find((it) => isItineraryMatch(it, dest));
    return itinerary ? itineraryFlightKey(itinerary) : '';
}

/** Khoá chuyến bay của một itinerary (search hoặc booking): giờ đi "2026-10-21 07:10:00" và "2026-10-21T07:10:00" như nhau */
export function itineraryFlightKey(itinerary: {
    segments?: { carrierCode?: string; flightNumber?: string; departure?: { at?: string } }[];
}): string {
    return (itinerary.segments ?? [])
        .map((s) => `${s.carrierCode ?? ''}${s.flightNumber ?? ''}@${(s.departure?.at ?? '').replace(' ', 'T').slice(0, 16)}`)
        .join('+');
}

/** Khoá chuyến của mọi itinerary trong flightInfo (object hoặc mảng) của Confirm price / Create booking / Retrieve */
export const flightKeysOf = (infos: { itineraries?: unknown[] } | { itineraries?: unknown[] }[] | null | undefined): string[] =>
    toArray(infos)
        .flatMap((i) => i.itineraries ?? [])
        .map((it) => itineraryFlightKey(it as Parameters<typeof itineraryFlightKey>[0]));

/** Khoá chuyến của từng segment: như flightKeysOf nhưng tách chuyến nối, không phụ thuộc cách API gộp segment vào itinerary */
export const segmentKeysOf = (infos: Parameters<typeof flightKeysOf>[0]): string[] =>
    flightKeysOf(infos).flatMap((key) => key.split('+'));

/** Điều kiện chọn fareOption, ví dụ theo hạng đặt chỗ */
export type FareFilter = (fareOption: FS_MODELS.FareOption, airline: string) => boolean;

/**
 * Tối đa `max` offer ứng viên cho từng chặng, theo thứ tự trong response, bỏ chuyến có khoá trong `exclude`.
 * Phần tử i ứng với originDestinations[i]; `tripIndexes[i]` là tripIndex gốc của chặng đó
 * (search lại riêng chặng lỗi thì request chỉ có chặng đó, nhưng tripIndex vẫn theo scenario). Mặc định i + 1.
 * Mỗi offer lấy fareOption đầu tiên; có `acceptFare` thì lấy fareOption đầu tiên thoả điều kiện, không có thì bỏ offer.
 */
export function selectOfferCandidates(
    offers: FlightOffer[],
    request: Pick<FS_MODELS.FlightSearchRequest, 'originDestinations'>,
    options: {
        criteriaPerTrip?: SelectionCriteria[];
        tripIndexes?: number[];
        exclude?: ReadonlySet<string>;
        acceptFare?: FareFilter;
        max: number;
    },
): TripCandidate[][] {
    const { criteriaPerTrip = [], tripIndexes, exclude, acceptFare, max } = options;
    const fareOptionOf = (offer: FlightOffer): FS_MODELS.FareOption | undefined =>
        acceptFare
            ? offer.fareOptions?.find((fo) => acceptFare(fo, offer.selectedValidatingAirlineCode ?? ''))
            : offer.fareOptions?.[0];
    return request.originDestinations.map((dest, index) =>
        findOffersForTrip(offers, dest, criteriaPerTrip[index] ?? {})
            .filter((offer) => !exclude?.has(offerFlightKey(offer, dest)))
            .map((offer) => ({ offer, fareOption: fareOptionOf(offer) }))
            .filter(({ fareOption }) => !acceptFare || fareOption !== undefined)
            .slice(0, max)
            .map(({ offer, fareOption }) => ({
                tripIndex: tripIndexes?.[index] ?? index + 1,
                flightOfferId: offer.flightOfferId,
                sessionKey: offer.sessionKey,
                fareOptionId: fareOption?.fareOptionId ?? '',
                airline: offer.selectedValidatingAirlineCode ?? '',
                provider: offer.provider,
                flightKey: offerFlightKey(offer, dest),
                itineraryId: offer.itineraries?.find((it) => isItineraryMatch(it, dest))?.id,
                fareOption,
                offer,
                price: snapshotOfFareOption(fareOption ?? {}),
            })),
    );
}

/**
 * Ứng viên của một chặng: TripSelection kèm khoá chuyến để loại trừ khi thất bại,
 * id itinerary của chặng trong offer (offer gộp nhiều chặng dùng để tách ghế / dịch vụ theo chặng),
 * fareOption đã chọn (kiểm công thức giá) và giá của nó (so với Confirm price, specs/price-match.md),
 * offer gốc trong response Search (so thông tin ngoài giá với Confirm price)
 */
export type TripCandidate = TripSelection & {
    flightKey: string;
    itineraryId?: string;
    fareOption?: FS_MODELS.FareOption;
    offer: FlightOffer;
    price: PriceSnapshot;
};

/** Khoá offer, giống cách ConfirmPrice gộp flightOfferRequest */
export const offerKeyOf = (trip: TripSelection): string => `${trip.sessionKey}|${trip.flightOfferId}|${trip.fareOptionId}`;

/** Nhóm các chuyến đã chọn theo offer, giữ thứ tự (giống cách buildConfirmPriceRequest gộp flightOfferRequest) */
export const groupTripsByOffer = (trips: TripCandidate[]): TripCandidate[][] => {
    const groups = new Map<string, TripCandidate[]>();
    for (const trip of trips) {
        const key = offerKeyOf(trip);
        groups.set(key, [...(groups.get(key) ?? []), trip]);
    }
    return [...groups.values()];
};

/** Chỉ số chặng của một offer: "1", offer gộp "1+2" */
export const tripIndexesOf = (offer: TripCandidate[] | undefined): string => offer?.map((t) => t.tripIndex).join('+') ?? '-';

/** Chuyến phải có ở bước sau của một offer, mỗi chặng một chuyến */
export const expectedFlightsOf = (offer: TripCandidate[]): { label: string; key: string }[] =>
    offer.map((t) => ({ label: `trip ${t.tripIndex}`, key: t.flightKey }));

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

/** Mã ghế trống theo model: F = khả dụng, O/null = không khả dụng (danh sách mã: SEAT_STATUS_CODES) */
export const AVAILABLE_SEAT_STATUS: SeatStatusCode = 'F';

/** Ghế trống và đủ thông tin để chọn ở API sau */
export type SelectableSeat = SeatOffer & {
    rowNumber: number;
    columnId: string;
    segmentId: string;
    itineraryId: string;
};

export function isAvailableSeat(seat: SeatOffer): boolean {
    return String(seat?.statusCode) === AVAILABLE_SEAT_STATUS;
}

export function isSelectableSeat(seat: SeatOffer): seat is SelectableSeat {
    return (
        isAvailableSeat(seat) &&
        seat.rowNumber != null &&
        !!seat.columnId &&
        !!seat.segmentId &&
        !!seat.itineraryId
    );
}

export function allSeatOffers(data: SeatOfferResponse): SeatOffer[] {
    return (data.cabinCompartments ?? []).flatMap((c) => c.seatOffers ?? []);
}

/**
 * Ghế trống, theo đúng thứ tự trong response (giống Postman).
 * `itineraryId`: chỉ lấy ghế của itinerary này (offer gộp nhiều chặng trả ghế của mọi chặng trong một response)
 */
export function collectSelectableSeats(data: SeatOfferResponse, itineraryId?: string): SelectableSeat[] {
    return allSeatOffers(data)
        .filter(isSelectableSeat)
        .filter((s) => !itineraryId || s.itineraryId === itineraryId);
}

/** Danh sách bắt đầu từ vị trí `start`, hết thì quay về đầu (test chạy song song chọn ghế khác nhau mà không thiếu ghế) */
const rotate = <T>(list: T[], start: number): T[] => {
    if (list.length === 0) return [];
    const from = start % list.length;
    return [...list.slice(from), ...list.slice(0, from)];
};

/**
 * Gán ghế cho `count` vị trí (vị trí i ứng với {{rowNumber<chặng>i+1}}), không assert.
 * `seatTypes[i]`: loại ghế bắt buộc của vị trí i (ví dụ IIF cho người lớn có em bé đi kèm); trống = ghế nào cũng được.
 * Vị trí có loại bắt buộc chọn trước, vị trí còn lại ưu tiên ghế không thuộc loại bắt buộc để không chiếm ghế IIF.
 * Không đủ ghế thì trả undefined.
 */
export function assignSeats(
    seats: SelectableSeat[],
    count: number,
    start: number,
    seatTypes: readonly (SeatType | undefined)[] = [],
): SelectableSeat[] | undefined {
    const ordered = rotate(seats, start);
    const reserved = new Set(seatTypes.filter(Boolean).map(String));
    const used = new Set<SelectableSeat>();
    const result: SelectableSeat[] = [];
    const slots = Array.from({ length: count }, (_, i) => i);

    // Vị trí có loại ghế bắt buộc
    for (const i of slots.filter((i) => seatTypes[i])) {
        const seat = ordered.find((s) => !used.has(s) && String(s.seatType ?? '') === String(seatTypes[i]));
        if (!seat) return undefined;
        used.add(seat);
        result[i] = seat;
    }
    // Vị trí còn lại: ưu tiên ghế không thuộc loại bắt buộc, hết mới lấy
    for (const i of slots.filter((i) => !seatTypes[i])) {
        const seat =
            ordered.find((s) => !used.has(s) && !reserved.has(String(s.seatType ?? ''))) ??
            ordered.find((s) => !used.has(s));
        if (!seat) return undefined;
        used.add(seat);
        result[i] = seat;
    }
    return result;
}

export function pickSeats(seats: SelectableSeat[]): SeatSelection[] {
    return seats.map((s, i) => ({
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
    throw new Error(`Case #${caseIndex}: not enough seats in slice (need ${passengers}, have ${free.length}). Increase SEATS_PER_CASE or change offer.`);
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
export type SelectableAncillary = AncillaryOffer & {
    id: string;
    itineraryId: string;
    category: string;
    travelerType?: TravelerType | null;
};

export function isSelectableAncillary(offer: AncillaryOffer): offer is SelectableAncillary {
    // Danh sách chưa qua schema: id sai kiểu không được làm crash lúc lọc
    return !!String(offer.id ?? '').trim() && !!String(offer.itineraryId ?? '').trim() && !!offer.category;
}

export function pickAncillaries(offers: SelectableAncillary[], count: number): AncillarySelection[] {
    return offers.slice(0, count).map((o) => ({
        id: o.id,
        category: String(o.category),
        itineraryId: o.itineraryId,
        segmentId: o.segmentId,
        travelerType: o.travelerType ?? undefined,
    }));
}

/** Lấy offer theo category, giữ đúng thứ tự trong response (giống Postman) */
export function collectByCategory(
    data: AncillaryOfferResponse,
    category: string,
    filter: AncillaryFilter = {},
): SelectableAncillary[] {
    return (data.ancillaryOffers ?? [])
        .filter((o) => String(o?.category) === category)
        .filter((o) => !filter.travelerType || String(o.travelerType) === filter.travelerType)
        .filter((o) => !filter.itineraryId || o.itineraryId === filter.itineraryId)
        .filter((o) => !filter.segmentId || o.segmentId === filter.segmentId)
        .filter(isSelectableAncillary);
}

export function pickIds(offers: SelectableAncillary[], count: number): string[] {
    return offers.slice(0, count).map((o) => o.id);
}

export function buildAncillaryOfferRequest(trip: TripSelection): AncillaryOfferRequest {
    return {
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

    if (travelers.length === 0) throw new Error('buildConfirmPriceRequest: travelers is empty');

    const trips = context.all();
    if (trips.length === 0) throw new Error('buildConfirmPriceRequest: context has no flight, search and store first');

    const travelerIds = travelers.map((t) => t.id);
    const groups = new Map<string, CP_MODELS.FlightOfferRequest>();

    for (const trip of trips) {
        const groupKey = offerKeyOf(trip);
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
                    `Trip ${trip.tripIndex}: ${seats.length} seats but only ${ids.length} travelerId to assign`,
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
    serviceType?: string;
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
// =====================================================================
// RETRIEVE + TICKET ISSUE
// =====================================================================

/** Request Retrieve cho một booking đã tạo. Thiếu hãng thì throw (API bắt buộc airline) */
export function buildRetrieveRequest(booking: FO_MODELS.CreatedBooking): BR_MODELS.BookingRetrieveRequest {
    if (!booking.airline) {
        throw new Error(`[TicketFlow] ${bookingTag(booking.pnrNumber)} has no airline, cannot call Retrieve`);
    }
    return { pnrNumber: booking.pnrNumber, airline: booking.airline };
}

/**
 * Request xuất vé từ kết quả Retrieve: confirmPrice = tổng flightInfo.totalPrice + currency của booking,
 * orderNumber lấy từ Retrieve (thiếu thì bỏ qua, field không bắt buộc).
 */
export function buildTicketIssueRequest(
    retrieveReq: BR_MODELS.BookingRetrieveRequest,
    booking: BR_MODELS.BookingRetrieveResponse,
): TI_MODELS.TicketIssueRequest {
    const infos = toArray(booking.flightInfo);
    const currency = infos.find((f) => f.currency)?.currency;
    if (!currency) {
        throw new Error(`[TicketFlow] ${bookingTag(retrieveReq.pnrNumber)}: Retrieve returned no currency, cannot build confirmPrice`);
    }
    return {
        pnrNumber: retrieveReq.pnrNumber,
        airline: retrieveReq.airline,
        confirmPrice: {
            totalAmount: round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0)),
            currency,
        },
        ...(booking.orderNumber ? { orderNumber: booking.orderNumber } : {}),
    };
}
