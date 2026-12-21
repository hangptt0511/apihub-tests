// validators/seat-match.validator.ts
/**
 * So ghế trong response (Confirm price, Create booking) với ghế đã chọn trong request.
 * Chỉ so số ghế, hành khách và chặng; không so giá ghế.
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { Seat, SeatOfferRequest } from '../models/confirm-price.model';
import { same, takeMatch } from '../utils/flight.utils';

type ActualSeat = Pick<Seat, 'name' | 'rowNumber' | 'columnId' | 'travelerId' | 'itineraryId' | 'segmentId'>;

const seatText = (s: ActualSeat): string =>
    `${s.rowNumber ?? '-'}${s.columnId ?? '-'} (traveler ${s.travelerId ?? '-'}, segment ${s.itineraryId ?? '-'}-${s.segmentId ?? '-'})`;

/** "01H", "1-H", "1h" → "1H": chỉ bỏ khác biệt về cách viết */
const normalizeSeatName = (name: string): string =>
    name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');

/**
 * 1. mỗi ghế đã chọn có đúng một ghế trong response (hàng, cột, hành khách, segment; itinerary theo takeMatch);
 * 2. response không có ghế ngoài request; 3. name (nếu có) = hàng + cột.
 * `step`: tên ngắn của bước ('confirm', 'create').
 */
export function expectSeatsMatch(tag: string, step: string, actual: ActualSeat[], requested: SeatOfferRequest[]): void {
    const actualText = actual.map(seatText).join(', ') || 'no seats';
    const used = new Set<ActualSeat>();

    for (const req of requested) {
        const candidates = actual.filter(
            (s) =>
                same(s.travelerId, req.travelerId) &&
                same(s.segmentId, req.segmentId) &&
                same(s.rowNumber, req.rowNumber) &&
                same(s.columnId, req.columnId),
        );
        const found = takeMatch(candidates, used, req.itineraryId);
        expect
            .soft(!!found, `${tag}: selected seat ${seatText(req)} not found, ${step} has ${actualText}`)
            .toBe(true);
    }

    const extra = actual.filter((s) => !used.has(s));
    expect
        .soft(extra.length, `${tag}: ${step} has seats not selected in request: ${extra.map(seatText).join(', ')}`)
        .toBe(0);

    for (const s of actual) {
        if (!s.name || s.rowNumber == null || !s.columnId) continue;
        expect
            .soft(normalizeSeatName(s.name), `${tag}: seat name "${s.name}" differs from row + column ${s.rowNumber}${s.columnId}`)
            .toBe(normalizeSeatName(`${s.rowNumber}${s.columnId}`));
    }
}

/** Cùng số phần tử thì so theo vị trí (hai chặng không lẫn nhau); khác thì gộp mỗi bên, so một lần với `mergedTag` */
export function expectSeatListsMatch(
    step: string,
    actual: { tag: string; seats: ActualSeat[] }[],
    requested: SeatOfferRequest[][],
    mergedTag: string,
): void {
    if (actual.length === requested.length) {
        actual.forEach((a, i) => expectSeatsMatch(a.tag, step, a.seats, requested[i]));
        return;
    }
    expectSeatsMatch(mergedTag, step, actual.flatMap((a) => a.seats), requested.flat());
}
