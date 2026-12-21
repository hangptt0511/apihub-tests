// utils/add-on.util.ts
/**
 * Dựng và gộp AddOnSnapshot (ghế, dịch vụ) của Confirm price / Create booking / Retrieve. Hàm thuần, không assert.
 */
import type { AddOnSnapshot, AncillaryItem, SeatItem } from '../models/add-on.model';

const round2 = (n: number): number => Math.round(n * 100) / 100;
const toArray = <T>(v: T | T[] | undefined | null): T[] =>
    v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
const text = (v: unknown): string => (v === undefined || v === null || v === '' ? '-' : String(v));

interface PricedLike {
    price?: { total?: number | null } | null;
    travelerId?: unknown;
    itineraryId?: unknown;
    segmentId?: unknown;
}

interface SeatLike extends PricedLike {
    rowNumber?: unknown;
    columnId?: unknown;
}

interface AncillaryLike extends PricedLike {
    category?: unknown;
    name?: unknown;
    quantity?: unknown;
}

/** flightInfo của Confirm price / Create booking / Retrieve (chỉ phần ghế, dịch vụ) */
export interface AddOnInfoLike {
    seats?: SeatLike[] | null;
    ancillaries?: AncillaryLike[] | null;
}

/** Ghế và dịch vụ của mọi flightInfo (object hoặc mảng) */
export function snapshotOfAddOns(infos: AddOnInfoLike | AddOnInfoLike[] | null | undefined): AddOnSnapshot {
    const list = toArray(infos);
    return {
        seats: list.flatMap((i) => toArray(i.seats)).map(
            (s): SeatItem => ({
                travelerId: text(s.travelerId),
                itineraryId: text(s.itineraryId),
                segmentId: text(s.segmentId),
                rowNumber: text(s.rowNumber),
                columnId: text(s.columnId),
                total: round2(s.price?.total ?? 0),
            }),
        ),
        ancillaries: list.flatMap((i) => toArray(i.ancillaries)).map(
            (a): AncillaryItem => ({
                travelerId: text(a.travelerId),
                itineraryId: text(a.itineraryId),
                segmentId: text(a.segmentId),
                category: text(a.category),
                name: text(a.name),
                quantity: text(a.quantity),
                total: round2(a.price?.total ?? 0),
            }),
        ),
    };
}

/** Gộp ghế, dịch vụ của nhiều quotation / booking (so cả order khi gộp / tách PNR) */
export const mergeAddOns = (list: AddOnSnapshot[]): AddOnSnapshot => ({
    seats: list.flatMap((a) => a.seats),
    ancillaries: list.flatMap((a) => a.ancillaries),
});

export interface LabeledAddOns {
    tag: string;
    addOns: AddOnSnapshot;
}

/**
 * Ghép từng cặp cần so: cùng số phần tử thì theo vị trí (so cả itineraryId);
 * khác thì gộp mỗi bên thành một cặp với `mergedTag`, bỏ itineraryId vì itinerary bị đánh số lại.
 */
export function pairAddOns(
    actual: LabeledAddOns[],
    expected: LabeledAddOns[],
    mergedTag: string,
): { tag: string; actual: AddOnSnapshot; expected: AddOnSnapshot; ignoreItinerary: boolean }[] {
    if (actual.length === expected.length) {
        return actual.map((a, i) => ({ tag: a.tag, actual: a.addOns, expected: expected[i].addOns, ignoreItinerary: false }));
    }
    return [
        {
            tag: mergedTag,
            actual: mergeAddOns(actual.map((a) => a.addOns)),
            expected: mergeAddOns(expected.map((e) => e.addOns)),
            ignoreItinerary: true,
        },
    ];
}
