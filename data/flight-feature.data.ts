import type { OfferFeature } from '../models/enums';

/** Feature hỗ trợ theo hãng, tách theo offer NDC / không NDC */
interface AirlineFeatureSupport {
    ndc?: readonly OfferFeature[];
    nonNdc?: readonly OfferFeature[];
}

const BOTH: readonly OfferFeature[] = ['SEAT', 'ANCILLARY'];
const SEAT_ONLY: readonly OfferFeature[] = ['SEAT'];
const ANCILLARY_ONLY: readonly OfferFeature[] = ['ANCILLARY'];
const NONE: readonly OfferFeature[] = [];

/**
 * Ghế / dịch vụ provider hỗ trợ theo hãng (selectedValidatingAirlineCode của offer) và isNdc.
 * Chép từ bảng flight_feature_restrictions của backend, booking flow chỉ dùng cột supported_feature_pre_book
 * (specs/flows/booking.md mục 3). Hãng không có trong bảng coi như không hỗ trợ feature nào.
 * Provider không khai báo ở đây thì không lọc theo feature.
 */
export const PROVIDER_FEATURE_SUPPORT: Record<string, Record<string, AirlineFeatureSupport>> = {
    '1G': {
        '3U': { nonNdc: BOTH },
        AA: { ndc: NONE },
        AC: { nonNdc: SEAT_ONLY },
        AF: { nonNdc: BOTH, ndc: BOTH },
        AI: { nonNdc: BOTH },
        AY: { nonNdc: BOTH },
        BI: { nonNdc: BOTH },
        BR: { ndc: BOTH },
        CI: { nonNdc: BOTH },
        CX: { nonNdc: BOTH, ndc: SEAT_ONLY },
        CZ: { nonNdc: SEAT_ONLY },
        EK: { nonNdc: SEAT_ONLY, ndc: BOTH },
        EY: { nonNdc: SEAT_ONLY, ndc: BOTH },
        GA: { nonNdc: SEAT_ONLY },
        JL: { nonNdc: ANCILLARY_ONLY },
        KC: { nonNdc: BOTH },
        KE: { nonNdc: BOTH },
        KL: { ndc: BOTH },
        KQ: { nonNdc: ANCILLARY_ONLY },
        LH: { nonNdc: BOTH, ndc: SEAT_ONLY },
        LO: { nonNdc: ANCILLARY_ONLY, ndc: BOTH },
        LX: { ndc: SEAT_ONLY },
        MF: { nonNdc: BOTH },
        MH: { nonNdc: BOTH, ndc: SEAT_ONLY },
        MU: { nonNdc: ANCILLARY_ONLY },
        NH: { ndc: BOTH },
        NZ: { nonNdc: BOTH },
        OD: { nonNdc: BOTH },
        OS: { ndc: SEAT_ONLY },
        OZ: { nonNdc: SEAT_ONLY },
        PG: { nonNdc: BOTH },
        PR: { nonNdc: BOTH },
        QF: { nonNdc: BOTH, ndc: BOTH },
        QR: { nonNdc: BOTH, ndc: BOTH },
        S7: { nonNdc: ANCILLARY_ONLY },
        SQ: { ndc: BOTH },
        TG: { nonNdc: BOTH },
        TK: { nonNdc: BOTH },
        UA: { ndc: BOTH },
        VN: { nonNdc: BOTH },
        WY: { nonNdc: SEAT_ONLY },
    },
};

/** Feature scenario cần: có ghế thì SEAT, có hành lý / suất ăn thì ANCILLARY */
export const requiredFeaturesOf = (scenario: {
    seatOfferRequests?: readonly unknown[];
    ancillaryOfferRequests?: readonly unknown[];
}): OfferFeature[] => [
    ...(scenario.seatOfferRequests?.length ? (['SEAT'] as const) : []),
    ...(scenario.ancillaryOfferRequests?.length ? (['ANCILLARY'] as const) : []),
];

/** Provider có bảng feature theo hãng không (1G); không có thì không lọc */
export const hasFeatureRestrictions = (provider: string): boolean => provider in PROVIDER_FEATURE_SUPPORT;

/** Hãng + isNdc của offer thuộc `provider` có hỗ trợ đủ `features` không */
export const supportsFeatures = (
    provider: string,
    airline: string,
    isNdc: boolean,
    features: readonly OfferFeature[],
): boolean => {
    const table = PROVIDER_FEATURE_SUPPORT[provider];
    if (!table) return true;
    const entry = table[airline];
    const supported = (isNdc ? entry?.ndc : entry?.nonNdc) ?? NONE;
    return features.every((f) => supported.includes(f));
};
