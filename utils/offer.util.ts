// utils/offer.util.ts
/**
 * Dạng chung của offer (Search) và flightInfo (Confirm price) để so thông tin ngoài giá. Hàm thuần, không assert.
 */

const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];

interface BaggageLike {
    quantity?: number | null;
    weight?: number | null;
    weightUnit?: string | null;
}

interface SegmentLike {
    id?: string;
    carrierCode?: string;
    flightNumber?: string;
    departure?: { at?: string };
    aircraft?: { code?: string } | null;
    operating?: { carrierCode?: string } | null;
    duration?: string;
}

interface FareDetailsLike {
    itineraryId?: string;
    segmentId?: string;
    fareClass?: string;
    cabin?: string;
    includedCheckedBags?: BaggageLike | null;
}

interface FareLike {
    travelerId?: string;
    fareDetailsBySegment?: unknown;
}

/** Phần chung của offer Search và flightInfo Confirm price */
interface OfferLike {
    itineraries?: { id?: string; segments?: unknown[] }[] | null;
    validatingAirlineCodes?: string[] | null;
    selectedValidatingAirlineCode?: string | null;
    isNdc?: boolean | null;
}

export interface OfferSnapshot {
    validatingAirlineCodes: string[];
    selectedValidatingAirlineCode?: string | null;
    isNdc?: boolean | null;
    /** Khoá chuyến của segment → field cần so */
    segments: Record<string, Record<string, unknown>>;
    /** travelerId + khoá chuyến → field cần so */
    fareDetails: Record<string, { travelerId: string; flightKey: string; values: Record<string, unknown> }>;
}

/** Khoá chuyến của một segment, cùng dạng itineraryFlightKey: `VU113@2026-12-27T20:00` */
export const segmentFlightKey = (s: Pick<SegmentLike, 'carrierCode' | 'flightNumber' | 'departure'>): string =>
    `${s.carrierCode ?? ''}${s.flightNumber ?? ''}@${(s.departure?.at ?? '').replace(' ', 'T').slice(0, 16)}`;

/** "1 x 20 KG"; không có thông tin hành lý thì undefined */
const baggageText = (b: BaggageLike | null | undefined): string | undefined =>
    b ? `${b.quantity ?? '-'} x ${b.weight ?? '-'} ${b.weightUnit ?? '-'}` : undefined;

/** `fares`: Search = fares của fareOption đã chọn, Confirm price = flightInfo.fares */
export function snapshotOfOffer(offer: OfferLike, fares: FareLike[] | null | undefined): OfferSnapshot {
    const segments: OfferSnapshot['segments'] = {};
    const keyById = new Map<string, string>();
    for (const itinerary of offer.itineraries ?? []) {
        for (const s of (itinerary.segments ?? []) as SegmentLike[]) {
            const key = segmentFlightKey(s);
            keyById.set(`${itinerary.id}-${s.id}`, key);
            segments[key] = {
                aircraft: s.aircraft?.code,
                duration: s.duration,
                operating: s.operating?.carrierCode,
            };
        }
    }

    const fareDetails: OfferSnapshot['fareDetails'] = {};
    for (const fare of fares ?? []) {
        for (const d of toArray(fare.fareDetailsBySegment as FareDetailsLike | FareDetailsLike[] | null)) {
            const travelerId = String(fare.travelerId ?? '-');
            const flightKey = keyById.get(`${d.itineraryId}-${d.segmentId}`);
            // fareDetails trỏ tới segment không có: để trống, bên kia sẽ báo "only in"
            if (!flightKey) continue;
            fareDetails[`${travelerId}|${flightKey}`] = {
                travelerId,
                flightKey,
                // Không so carryOnBags: Confirm price trả khác Search (1G), bỏ theo quyết định của người dùng
                values: {
                    fareClass: d.fareClass,
                    cabin: d.cabin,
                    includedCheckedBags: baggageText(d.includedCheckedBags),
                },
            };
        }
    }

    return {
        validatingAirlineCodes: offer.validatingAirlineCodes ?? [],
        selectedValidatingAirlineCode: offer.selectedValidatingAirlineCode,
        isNdc: offer.isNdc,
        segments,
        fareDetails,
    };
}
