// validators/offer-match.validator.ts
/**
 * So thông tin offer (ngoài giá) giữa Search và Confirm price: hãng xuất vé, NDC, tripType,
 * chi tiết segment và hạng vé / hành lý miễn cước của từng hành khách.
 * Segment ghép bằng khoá chuyến (segmentFlightKey), không bằng itineraryId / segmentId, vì Confirm price đánh số lại.
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { OfferSnapshot } from '../utils/offer.util';

const textOf = (v: unknown): string => (v === undefined || v === null || v === '' ? '-' : String(v));
const listText = (list: unknown[]): string => [...new Set(list.map(textOf))].sort().join(',') || '-';

/**
 * Hành lý ký gửi: Confirm price không trả đơn vị ("1 x 0 -", provider 1G) thì bỏ đơn vị của cả hai bên, chỉ so số kiện và trọng lượng.
 * Có trả đơn vị thì vẫn so đủ.
 */
const ignoreMissingUnit = (field: string, actual: string, expected: string): [string, string] => {
    if (field !== 'includedCheckedBags' || !actual.endsWith(' -')) return [actual, expected];
    const withoutUnit = (text: string): string => text.replace(/^(\S+ x \S+) .+$/, '$1');
    return [withoutUnit(actual), withoutUnit(expected)];
};

/** Field được hạ xuống cảnh báo khi có `warnings`; field khác vẫn là expect.soft */
const WARN_FIELDS: readonly string[] = ['operating', 'includedCheckedBags'];

/** `<label>: (<thực tế>) != <nguồn> (<kỳ vọng>)`, không ghi tên bước này (specs/test-logging.md mục 5.7) */
const mismatchText = (label: string, actual: string, source: string, expected: string): string =>
    `${label}: (${actual}) != ${source} (${expected})`;

const expectSame = (label: string, actual: string, source: string, expected: string): void =>
    expect.soft(actual, mismatchText(label, actual, source, expected)).toBe(expected);

/**
 * So các offer đã chọn với các quotation sinh ra từ chúng (thường 1 quotation; khác số lượng thì gộp cả lượt).
 * 1. cùng tập validatingAirlineCodes, selectedValidatingAirlineCode, isNdc;
 * 2. từng segment có ở cả hai bên: cùng chi tiết (máy bay, duration, hãng khai thác);
 * 3. từng hành khách + segment: cùng hạng vé và hành lý ký gửi; thiếu ở một bên là lỗi
 *    (trừ đơn vị hành lý ký gửi mà Confirm price không trả: ignoreMissingUnit).
 * `warnings`: có truyền thì lệch ở WARN_FIELDS chỉ ghi message vào mảng này, không làm test fail.
 * Segment chỉ có ở một bên do expectFlightsMatch báo, ở đây bỏ qua để không báo hai lần.
 */
export function expectOffersMatch(
    tag: string,
    actual: OfferSnapshot[],
    source: string,
    expected: OfferSnapshot[],
    warnings?: string[],
): void {
    const expectField = (field: string, label: string, actualText: string, expectedText: string): void => {
        if (!warnings || !WARN_FIELDS.includes(field)) {
            expectSame(`${label} ${field}`, actualText, source, expectedText);
        } else if (actualText !== expectedText) {
            warnings.push(mismatchText(`${label} ${field}`, actualText, source, expectedText));
        }
    };

    for (const field of ['validatingAirlineCodes', 'selectedValidatingAirlineCode', 'isNdc'] as const) {
        const valuesOf = (list: OfferSnapshot[]): string => listText(list.flatMap((o): unknown[] => [o[field]].flat()));
        expectSame(`${tag} ${field}`, valuesOf(actual), source, valuesOf(expected));
    }

    const merge = <T>(list: Record<string, T>[]): Record<string, T> => Object.assign({}, ...list);
    const actualSegments = merge(actual.map((o) => o.segments));
    const expectedSegments = merge(expected.map((o) => o.segments));
    const actualFares = merge(actual.map((o) => o.fareDetails));
    const expectedFares = merge(expected.map((o) => o.fareDetails));

    for (const [key, segment] of Object.entries(expectedSegments)) {
        const other = actualSegments[key];
        if (!other) continue;
        for (const [field, value] of Object.entries(segment)) {
            expectField(field, `${tag} Segment ${key}`, textOf(other[field]), textOf(value));
        }
    }

    for (const key of new Set([...Object.keys(expectedFares), ...Object.keys(actualFares)])) {
        const a = actualFares[key];
        const e = expectedFares[key];
        const flightKey = (a ?? e).flightKey;
        if (!actualSegments[flightKey] || !expectedSegments[flightKey]) continue;

        const label = `${tag} Fare details of traveler ${(a ?? e).travelerId} on ${flightKey}`;
        if (!a || !e) {
            // Thiếu ở bên nào thì bên đó in '-'\n            expect.soft(!!a, mismatchText(label, a ? 'present' : '-', source, e ? 'present' : '-')).toBe(!!e);
            continue;
        }
        for (const [field, value] of Object.entries(e.values)) {
            const [actualText, expectedText] = ignoreMissingUnit(field, textOf(a.values[field]), textOf(value));
            expectField(field, label, actualText, expectedText);
        }
    }
}
