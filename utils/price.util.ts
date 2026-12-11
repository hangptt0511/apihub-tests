// utils/price.util.ts
/**
 * Dựng và gộp PriceSnapshot (specs/price-match.md mục 3.1, 3.3). Hàm thuần, không assert.
 */
import type { FareSnapshot, PriceSnapshot } from '../models/price.model';

// Không import flight.utils: flight.utils dùng snapshotOfFareOption lúc chọn chuyến, tránh import vòng
const round2 = (n: number): number => Math.round(n * 100) / 100;
const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
const sumTotals = (items: PricedItem[]): number => round2(items.reduce((s, x) => s + (x.price?.total ?? 0), 0));

/** Phần fare cần cho snapshot (cấu trúc chung của Search, Confirm price, Create booking, Retrieve) */
interface FareLike {
    travelerId?: string | null;
    travelerType?: unknown;
    price?: { total?: number | null } | null;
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

/** travelerId → fare; một travelerId ở nhiều flightInfo thì cộng total, giữ type đầu tiên */
const faresOf = (fares: FareLike[]): Record<string, FareSnapshot> => {
    const result: Record<string, FareSnapshot> = {};
    for (const f of fares) {
        const id = String(f.travelerId ?? '-');
        const type = f.travelerType != null && f.travelerType !== '' ? String(f.travelerType) : undefined;
        const prev = result[id];
        result[id] = {
            type: prev?.type ?? type,
            total: round2((prev?.total ?? 0) + (f.price?.total ?? 0)),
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
    const addOnTotal = round2(
        list.reduce((s, i) => s + sumTotals(toArray(i.seats)) + sumTotals(toArray(i.ancillaries)), 0),
    );
    return {
        fares: faresOf(list.flatMap((i) => i.fares ?? [])),
        fareTotal: round2(total - addOnTotal),
        addOnTotal,
        currency: commonCurrency(list.map((i) => i.currency)),
    };
}

/** Gộp nhiều snapshot (so cả lượt): cộng giá; addOnTotal undefined nếu mọi phần tử undefined */
export function mergeSnapshots(list: PriceSnapshot[]): PriceSnapshot {
    const fares: Record<string, FareSnapshot> = {};
    for (const s of list) {
        for (const [id, f] of Object.entries(s.fares)) {
            fares[id] = { type: fares[id]?.type ?? f.type, total: round2((fares[id]?.total ?? 0) + f.total) };
        }
    }
    const addOns = list.map((s) => s.addOnTotal).filter((a): a is number => a !== undefined);
    return {
        fares,
        fareTotal: round2(list.reduce((s, x) => s + x.fareTotal, 0)),
        addOnTotal: addOns.length > 0 ? round2(addOns.reduce((s, a) => s + a, 0)) : undefined,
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
