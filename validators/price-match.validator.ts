// validators/price-match.validator.ts
/**
 * So giá giữa hai bước liền nhau (specs/price-match.md mục 3.2): Search → Confirm price → Create booking → Retrieve.
 * Một hàm cho mọi cặp bước; dữ liệu mỗi bên là PriceSnapshot (utils/price.util.ts).
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { PriceSnapshot } from '../models/price.model';
import { priceMismatchMessage, round2 } from '../utils/flight.utils';
import { pairSnapshots, type LabeledSnapshot } from '../utils/price.util';

/**
 * `step` / `source`: tên ngắn của bước này / bước trước ('confirm' / 'search', 'create' / 'confirm', 'retrieve' / 'create').
 * 1. cùng tập travelerId; 2. cùng travelerType theo id; 3. cùng price.total theo id;
 * 4. cùng giá vé; 5. cùng ghế + dịch vụ (khi cả hai có); 6. cùng currency (khi cả hai có)
 */
export function expectPricesMatch(
    tag: string,
    step: string,
    actual: PriceSnapshot,
    source: string,
    expected: PriceSnapshot,
): void {
    for (const id of new Set([...Object.keys(expected.fares), ...Object.keys(actual.fares)])) {
        const ft = `${tag} Fare of traveler ${id}`;
        const a = actual.fares[id];
        const e = expected.fares[id];
        if (!a || !e) {
            const onlyIn = a ? `${step} (${round2(a.total)})` : `${source} (${round2(e!.total)})`;
            expect.soft(a?.total, `${ft}: only in ${onlyIn}`).toBe(e?.total);
            continue;
        }
        if (a.type && e.type) {
            expect.soft(a.type, `${ft}: ${step} type ${a.type} != ${source} type ${e.type}`).toBe(e.type);
        }
        expect.soft(a.total, priceMismatchMessage(ft, step, a.total, source, e.total)).toBeCloseTo(e.total, 2);
    }

    expect
        .soft(actual.fareTotal, priceMismatchMessage(`${tag} Total fare`, step, actual.fareTotal, source, expected.fareTotal))
        .toBeCloseTo(expected.fareTotal, 2);

    if (actual.addOnTotal !== undefined && expected.addOnTotal !== undefined) {
        expect
            .soft(
                actual.addOnTotal,
                priceMismatchMessage(
                    `${tag} Seats + ancillaries`,
                    step,
                    actual.addOnTotal,
                    source,
                    expected.addOnTotal,
                ),
            )
            .toBeCloseTo(expected.addOnTotal, 2);
    }

    if (actual.currency && expected.currency) {
        expect
            .soft(actual.currency, `${tag} Currency: ${step} ${actual.currency} != ${source} ${expected.currency}`)
            .toBe(expected.currency);
    }
}

/** Ghép hai bên (mục 3.3) rồi so từng cặp */
export function expectPriceListsMatch(
    step: string,
    actual: LabeledSnapshot[],
    source: string,
    expected: LabeledSnapshot[],
    mergedTag: string,
): void {
    for (const pair of pairSnapshots(actual, expected, mergedTag)) {
        expectPricesMatch(pair.tag, step, pair.actual, source, pair.expected);
    }
}
