// utils/price.util.ts
/**
 * Dựng và gộp PriceSnapshot (specs/price-match.md mục 3.1, 3.3). Hàm thuần, không assert.
 */
import type { FarePriceParts, FareSnapshot, PriceSnapshot } from '../models/price.model';

// Không import flight.utils: flight.utils dùng snapshotOfFareOption lúc chọn chuyến, tránh import vòng
const round2 = (n: number): number => Math.round(n * 100) / 100;
const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
const sumTotals = (items: PricedItem[]): number => round2(items.reduce((s, x) => s + (x.price?.total ?? 0), 0));

/** Phần fare cần cho snapshot (cấu trúc chung của Search, Confirm price, Create booking, Retrieve) */
interface FareLike {
    travelerId?: string | null;
    travelerType?: unknown;
    price?: {
        total?: number | null;
        base?: number | null;
        taxes?: number | { amount?: number | null }[] | null;
        serviceFee?: number | null;
        commission?: number | null;
        discount?: number | null;
    } | null;
}

interface PricedItem {
    price?: { total?: number | null } | null;
}

/** fareOption của Search */
export interface FareOptionLike {
    totalPrice?: number | null;
    currency?: string | null;
    fares?: FareLike[] | null;
}

/** flightInfo của Confirm price / Create booking / Retrieve */
export interface FlightInfoLike {
    totalPrice?: number | null;
    currency?: string | null;
    fares?: FareLike[] | null;
    seats?: PricedItem[] | null;
    ancillaries?: PricedItem[] | null;
}

/** Thành phần giá của một fare (taxes là số hoặc mảng { amount }); thiếu tính là 0 */
const partsOfFare = (price: FareLike['price']): FarePriceParts => {
    const taxes = price?.taxes;
    return {
        base: round2(price?.base ?? 0),
        taxes: round2(Array.isArray(taxes) ? taxes.reduce((s, t) => s + (t?.amount ?? 0), 0) : (taxes ?? 0)),
        serviceFee: round2(price?.serviceFee ?? 0),
        commission: round2(price?.commission ?? 0),
        discount: round2(price?.discount ?? 0),
    };
};

/** Cộng thành phần hai fare cùng travelerId (nhiều flightInfo / nhiều booking) */
const addParts = (a: FarePriceParts | undefined, b: FarePriceParts | undefined): FarePriceParts | undefined => {
    if (!a || !b) return a ?? b;
    return {
        base: round2(a.base + b.base),
        taxes: round2(a.taxes + b.taxes),
        serviceFee: round2(a.serviceFee + b.serviceFee),
        commission: round2(a.commission + b.commission),
        discount: round2(a.discount + b.discount),
    };
};

/** travelerId → fare; một travelerId ở nhiều flightInfo thì cộng total và thành phần, giữ type đầu tiên */
const faresOf = (fares: FareLike[]): Record<string, FareSnapshot> => {
    const result: Record<string, FareSnapshot> = {};
    for (const f of fares) {
        const id = String(f.travelerId ?? '-');
        const type = f.travelerType != null && f.travelerType !== '' ? String(f.travelerType) : undefined;
        const prev = result[id];
        result[id] = {
            type: prev?.type ?? type,
            total: round2((prev?.total ?? 0) + (f.price?.total ?? 0)),
            parts: addParts(prev?.parts, partsOfFare(f.price)),
        };
    }
    return result;
};

/** currency chung; các phần tử khác nhau thì undefined (kiểm currency nội bộ đã có ở validator từng bước) */
const commonCurrency = (list: (string | null | undefined)[]): string | undefined => {
    const values = [...new Set(list.filter((c): c is string => !!c))];
    return values.length === 1 ? values[0] : undefined;
};

/** Search: giá vé = fareOption.totalPrice, không có ghế / dịch vụ */
export function snapshotOfFareOption(fareOption: FareOptionLike): PriceSnapshot {
    return {
        fares: faresOf(fareOption.fares ?? []),
        fareTotal: round2(fareOption.totalPrice ?? 0),
        currency: fareOption.currency ?? undefined,
    };
}

/** Confirm price / Create booking / Retrieve: giá vé = totalPrice − ghế − dịch vụ */
export function snapshotOfFlightInfos(infos: FlightInfoLike | FlightInfoLike[] | null | undefined): PriceSnapshot {
    const list = toArray(infos);
    const total = round2(list.reduce((s, i) => s + (i.totalPrice ?? 0), 0));
    const seatTotal = round2(list.reduce((s, i) => s + sumTotals(toArray(i.seats)), 0));
    const ancillaryTotal = round2(list.reduce((s, i) => s + sumTotals(toArray(i.ancillaries)), 0));
    const addOnTotal = round2(seatTotal + ancillaryTotal);
    return {
        fares: faresOf(list.flatMap((i) => i.fares ?? [])),
        totalPrice: total,
        fareTotal: round2(total - addOnTotal),
        seatTotal,
        ancillaryTotal,
        addOnTotal,
        currency: commonCurrency(list.map((i) => i.currency)),
    };
}

/** Cộng các giá có giá trị; mọi phần tử undefined thì undefined */
const sumDefined = (values: (number | undefined)[]): number | undefined => {
    const list = values.filter((v): v is number => v !== undefined);
    return list.length > 0 ? round2(list.reduce((s, v) => s + v, 0)) : undefined;
};

/** Gộp nhiều snapshot (so cả lượt): cộng giá; totalPrice / addOnTotal undefined nếu mọi phần tử undefined */
export function mergeSnapshots(list: PriceSnapshot[]): PriceSnapshot {
    const fares: Record<string, FareSnapshot> = {};
    for (const s of list) {
        for (const [id, f] of Object.entries(s.fares)) {
            fares[id] = {
                type: fares[id]?.type ?? f.type,
                total: round2((fares[id]?.total ?? 0) + f.total),
                parts: addParts(fares[id]?.parts, f.parts),
            };
        }
    }
    return {
        fares,
        totalPrice: sumDefined(list.map((s) => s.totalPrice)),
        fareTotal: round2(list.reduce((s, x) => s + x.fareTotal, 0)),
        seatTotal: sumDefined(list.map((s) => s.seatTotal)),
        ancillaryTotal: sumDefined(list.map((s) => s.ancillaryTotal)),
        addOnTotal: sumDefined(list.map((s) => s.addOnTotal)),
        currency: commonCurrency(list.map((s) => s.currency)),
    };
}

/** Snapshot kèm tag dùng trong message */
export interface LabeledSnapshot {
    tag: string;
    price: PriceSnapshot;
}

/**
 * Ghép hai bên để so (mục 3.3): cùng số phần tử thì theo vị trí (tag của bên actual);
 * khác thì gộp mỗi bên, so một lần với `mergedTag`.
 */
export function pairSnapshots(
    actual: LabeledSnapshot[],
    expected: LabeledSnapshot[],
    mergedTag: string,
): { tag: string; actual: PriceSnapshot; expected: PriceSnapshot }[] {
    if (actual.length === expected.length) {
        return actual.map((a, i) => ({ tag: a.tag, actual: a.price, expected: expected[i].price }));
    }
    return [
        {
            tag: mergedTag,
            actual: mergeSnapshots(actual.map((a) => a.price)),
            expected: mergeSnapshots(expected.map((e) => e.price)),
        },
    ];
}
