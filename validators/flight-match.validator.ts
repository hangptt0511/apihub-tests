// validators/flight-match.validator.ts
/**
 * So chuyến bay giữa hai bước: Search → Confirm price / Create booking, Create booking → Retrieve.
 * So bằng khoá chuyến (itineraryFlightKey: số hiệu + giờ đi của từng segment), không so itinerary id
 * vì mỗi bước đánh số lại. Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';

/** Chuyến phải có: `label` hiện trong message ('trip 1', 'itinerary 1') */
export interface ExpectedFlight {
    label: string;
    key: string;
}

/**
 * Mọi chuyến trong `expected` phải có trong `actual`, không thiếu, không thừa, không xét thứ tự.
 * `source`: tên ngắn của bước đem so ('search', 'create'). Message không ghi tên bước này (specs/test-logging.md mục 5.7):
 * `<tag> flight of trip 1: (TR469@2027-01-01T19:10) != search (TR469@2027-01-01T19:15)`.
 * `unit`: khoá là của cả itinerary hay của từng segment (dùng trong message).
 */
export function expectFlightsMatch(
    tag: string,
    actual: string[],
    source: string,
    expected: ExpectedFlight[],
    unit: 'itinerary' | 'segment' = 'itinerary',
): void {
    const actualText = actual.join(', ') || `no ${unit}`;

    // Mỗi phần tử chỉ khớp một chuyến
    const remaining = [...actual];
    for (const { label, key } of expected) {
        const at = remaining.indexOf(key);
        if (at >= 0) remaining.splice(at, 1);
        expect.soft(at >= 0, `${tag} flight of ${label}: (${actualText}) != ${source} (${key})`).toBe(true);
    }
    expect
        .soft(
            actual.length,
            `${tag} ${unit} count: (${actual.length}) != ${source} (${expected.length}), got ${actualText}`,
        )
        .toBe(expected.length);
}

/** Cùng số phần tử thì so theo vị trí (tag của bên actual); khác thì gộp mỗi bên, so một lần với `mergedTag` */
export function expectFlightListsMatch(
    actual: { tag: string; keys: string[] }[],
    source: string,
    expected: ExpectedFlight[][],
    mergedTag: string,
): void {
    if (actual.length === expected.length) {
        actual.forEach((a, i) => expectFlightsMatch(a.tag, a.keys, source, expected[i]));
        return;
    }
    expectFlightsMatch(mergedTag, actual.flatMap((a) => a.keys), source, expected.flat());
}
