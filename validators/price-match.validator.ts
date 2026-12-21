// validators/price-match.validator.ts
/**
 * So giá giữa hai bước liền nhau (specs/price-match.md mục 3.2): Search → Confirm price → Create booking → Retrieve.
 * Một hàm cho mọi cặp bước; dữ liệu mỗi bên là PriceSnapshot (utils/price.util.ts).
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { PriceSnapshot } from '../models/price.model';
import {
    fareFromTotalMismatchMessage,
    fareStepMismatchMessage,
    priceMismatchMessage,
    round2,
    totalPriceStepMismatchMessage,
    type TotalPriceParts,
} from '../utils/flight.utils';
import { pairSnapshots, type LabeledSnapshot } from '../utils/price.util';

/** Thành phần giá của snapshot có flightInfo, cho message so totalPrice */
const partsOf = (s: PriceSnapshot): TotalPriceParts => ({
    totalPrice: s.totalPrice ?? 0,
    fares: s.fareTotal,
    seats: s.seatTotal ?? 0,
    ancillaries: s.ancillaryTotal ?? 0,
});

/** So một giá. Có `warnings` thì lệch chỉ ghi message vào đó, không làm test fail */
const expectPrice = (actual: number, expected: number, message: string, warnings?: string[]): void => {
    if (!warnings) {
        expect.soft(actual, message).toBeCloseTo(expected, 2);
        return;
    }
    // Cùng ngưỡng với toBeCloseTo(x, 2); viết phủ định để NaN cũng tính là lệch
    if (!(Math.abs(actual - expected) < 0.005)) warnings.push(message);
};

/** Tuỳ chọn của expectPricesMatch / expectPriceListsMatch */
export interface PriceMatchOptions {
    warnings?: string[];
    detailed?: boolean;
}

/**
 * `source`: tên ngắn của bước trước ('search', 'confirm', 'create'). Message không ghi tên bước này (hàng log đã có bước):
 * `<tag> flightInfo.totalPrice: (…) = fares (…) + seats (…) + ancillaries (…) != confirm (…) = … (diff …)` (specs/test-logging.md mục 5.7).
 * 1. cùng tập travelerId; 2. cùng travelerType theo id; 3. cùng price.total theo id;
 * 4a. hai bên có flightInfo: cùng flightInfo.totalPrice (tổng thật); 4b. bên trước là Search: cùng giá vé
 * (totalPrice − ghế − dịch vụ = fareOption.totalPrice); 6. cùng currency (khi cả hai có).
 * Thành phần từng fare (base, taxes...) chỉ kiểm trong từng bước, không so giữa hai bước (specs/price-match.md PM12)
 * `warnings`: có truyền thì lệch giá ở mục 3, 4 chỉ ghi cảnh báo vào mảng này; các mục khác vẫn là expect.soft
 * `detailed`: in thành phần giá trong message (chỉ Create booking và Retrieve, specs/price-match.md mục 3.2a)
 */
export function expectPricesMatch(
    tag: string,
    actual: PriceSnapshot,
    source: string,
    expected: PriceSnapshot,
    { warnings, detailed = false }: PriceMatchOptions = {},
): void {
    for (const id of new Set([...Object.keys(expected.fares), ...Object.keys(actual.fares)])) {
        const ft = `${tag} fares.travelerId (${id})`;
        const a = actual.fares[id];
        const e = expected.fares[id];
        if (!a || !e) {
            // Thiếu ở bên nào thì bên đó in '-'
            const text = (x?: { total: number }): string => (x ? `${round2(x.total)}` : '-');
            expect.soft(a?.total, `${ft}: (${text(a)}) != ${source} (${text(e)})`).toBe(e?.total);
            continue;
        }
        if (a.type && e.type) {
            expect.soft(a.type, `${ft} travelerType: (${a.type}) != ${source} (${e.type})`).toBe(e.type);
        }
        expectPrice(a.total, e.total, fareStepMismatchMessage(ft, a, source, e, detailed), warnings);
    }

    if (actual.totalPrice !== undefined && expected.totalPrice !== undefined) {
        // Hai bên đều có flightInfo (Confirm ↔ Create ↔ Retrieve): so tổng thật, message in thành phần hai bên.
        // Không so riêng ghế + dịch vụ: totalPrice đã gồm (PM11)
        expectPrice(
            actual.totalPrice,
            expected.totalPrice,
            totalPriceStepMismatchMessage(tag, partsOf(actual), source, partsOf(expected), detailed),
            warnings,
        );
    } else {
        // Bên trước là Search (không có ghế / dịch vụ): so giá vé = totalPrice − ghế − dịch vụ
        expectPrice(
            actual.fareTotal,
            expected.fareTotal,
            actual.totalPrice !== undefined
                ? fareFromTotalMismatchMessage(tag, partsOf(actual), source, expected.fareTotal, detailed)
                : priceMismatchMessage(`${tag} fareOption.totalPrice`, actual.fareTotal, source, expected.fareTotal),
            warnings,
        );
    }

    if (actual.currency && expected.currency) {
        expect
            .soft(actual.currency, `${tag} currency: (${actual.currency}) != ${source} (${expected.currency})`)
            .toBe(expected.currency);
    }
}

/** Ghép hai bên (mục 3.3) rồi so từng cặp */
export function expectPriceListsMatch(
    actual: LabeledSnapshot[],
    source: string,
    expected: LabeledSnapshot[],
    mergedTag: string,
    options: PriceMatchOptions = {},
): void {
    for (const pair of pairSnapshots(actual, expected, mergedTag)) {
        expectPricesMatch(pair.tag, pair.actual, source, pair.expected, options);
    }
}
