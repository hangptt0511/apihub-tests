// validators/add-on-match.validator.ts
/**
 * So ghế và dịch vụ giữa hai bước liền nhau (specs/flows/booking.md 5.7a, 6.6a):
 * Confirm price → Create booking → Retrieve. Dữ liệu mỗi bên là AddOnSnapshot (utils/add-on.util.ts).
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { AddOnSnapshot, AncillaryItem, SeatItem } from '../models/add-on.model';
import { MATCHED_ANCILLARY_CATEGORIES } from '../models/enums';
import { pairAddOns, type LabeledAddOns } from '../utils/add-on.util';
import { same } from '../utils/flight.utils';

const seatText = (s: SeatItem): string =>
    `${s.rowNumber}${s.columnId} (traveler ${s.travelerId}, segment ${s.itineraryId}-${s.segmentId}, total (${s.total}))`;

const ancillaryText = (a: AncillaryItem): string =>
    `${a.category} "${a.name}" x${a.quantity} (traveler ${a.travelerId}, segment ${a.itineraryId}-${a.segmentId}, total (${a.total}))`;

const seatKey = (s: SeatItem, ignoreItinerary: boolean): string =>
    [s.travelerId, ignoreItinerary ? '' : s.itineraryId, s.segmentId, s.rowNumber, s.columnId, s.total].join('|');

const ancillaryKey = (a: AncillaryItem, ignoreItinerary: boolean): string =>
    [a.travelerId, ignoreItinerary ? '' : a.itineraryId, a.segmentId, a.category, a.name, a.quantity, a.total].join('|');

/**
 * Mỗi phần tử của bước trước có đúng một phần tử giống hệt ở bước này (theo `keyOf`), và ngược lại.
 * Message: `<tag>: <kind> <text> from <source> not found` / `<tag>: <kind> <text> not in <source>`.
 */
function expectItemsMatch<T>(
    tag: string,
    kind: string,
    source: string,
    actual: T[],
    expected: T[],
    keyOf: (item: T) => string,
    textOf: (item: T) => string,
): void {
    const remaining = new Map<string, T[]>();
    for (const item of actual) remaining.set(keyOf(item), [...(remaining.get(keyOf(item)) ?? []), item]);

    for (const item of expected) {
        const bucket = remaining.get(keyOf(item));
        const found = !!bucket?.length;
        if (found) bucket!.shift();
        expect.soft(found, `${tag}: ${kind} ${textOf(item)} from ${source} not found`).toBe(true);
    }
    for (const item of [...remaining.values()].flat()) {
        expect.soft(false, `${tag}: ${kind} ${textOf(item)} not in ${source}`).toBe(true);
    }
}

/** Chỉ so dịch vụ thuộc MATCHED_ANCILLARY_CATEGORIES (hành lý, suất ăn); nhóm khác hãng có thể tặng thêm tuỳ fare */
const matchedAncillaries = (items: AncillaryItem[]): AncillaryItem[] =>
    items.filter((a) => MATCHED_ANCILLARY_CATEGORIES.some((c) => same(c, a.category)));

/** So ghế, dịch vụ (hành lý, suất ăn) của một cặp. `source`: tên ngắn của bước trước ('confirm', 'create') */
export function expectAddOnsMatch(
    tag: string,
    actual: AddOnSnapshot,
    source: string,
    expected: AddOnSnapshot,
    ignoreItinerary = false,
): void {
    expectItemsMatch(tag, 'seat', source, actual.seats, expected.seats, (s) => seatKey(s, ignoreItinerary), seatText);
    expectItemsMatch(
        tag,
        'ancillary',
        source,
        matchedAncillaries(actual.ancillaries),
        matchedAncillaries(expected.ancillaries),
        (a) => ancillaryKey(a, ignoreItinerary),
        ancillaryText,
    );
}

/** Cùng số phần tử thì so theo vị trí; khác (gộp / tách PNR) thì so cả order với `mergedTag`, bỏ itineraryId */
export function expectAddOnListsMatch(
    actual: LabeledAddOns[],
    source: string,
    expected: LabeledAddOns[],
    mergedTag: string,
): void {
    for (const pair of pairAddOns(actual, expected, mergedTag)) {
        expectAddOnsMatch(pair.tag, pair.actual, source, pair.expected, pair.ignoreItinerary);
    }
}
