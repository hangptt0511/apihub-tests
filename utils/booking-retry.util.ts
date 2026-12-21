// utils/booking-retry.util.ts
// Hàm thuần cho retry đổi dữ liệu của booking flow (specs/flows/booking.md mục 10): tra bảng lỗi, tìm chặng lỗi.
import type { ApiResponse } from '../core/types';
import type * as FO_MODELS from '../models/flight-order.model';
import { RETRY_ACTIONS, WRAPPER_ERROR_CODES, type RetryAction } from '../models/enums';
import { BookingErrorDataSchema } from '../schemas/booking-create.schema';
import { bookingTag, toArray } from './flight.utils';

/**
 * Một lỗi được phép retry bằng cách đổi dữ liệu (bảng RETRYABLE_ERRORS ở data/booking-retry.data.ts).
 * - step: tên bước trong log ('create booking', 'confirm price'...), giống stepNameOf của recorder
 * - status: HTTP status chấp nhận; bỏ trống = mọi status
 * - code: mã lỗi thật (error.code, hoặc reasons[].code khi error.code là mã bọc ngoài trong WRAPPER_ERROR_CODES)
 * Khai báo ở đây (không import data/) để validator dùng được file này mà không phụ thuộc ngược lên data/.
 */
export interface RetryableError {
    step: string;
    status?: readonly number[];
    code: string;
    action: RetryAction;
}

// =====================================================================
// TRA BẢNG LỖI
// =====================================================================

/**
 * Mã lỗi thật của response: `error.code`, hoặc `error.data.reasons[].code` khi `error.code` là mã bọc ngoài.
 * Mã bọc mà không đọc được `reasons` (sai kiểu, rỗng) thì trả mảng rỗng: không đủ thông tin để retry.
 */
export function errorCodesOf(res: Pick<ApiResponse<unknown>, 'error'>): string[] {
    const code = res.error?.code?.trim();
    if (!code) return [];
    if (!(WRAPPER_ERROR_CODES as readonly string[]).includes(code)) return [code];

    const parsed = BookingErrorDataSchema.safeParse(res.error?.data);
    if (!parsed.success) return [];
    return (parsed.data.reasons ?? []).map((r) => r.code.trim()).filter(Boolean);
}

export interface RetryDecision {
    action: RetryAction;
    /** Mã lỗi thật đã khớp bảng, để ghi log */
    codes: string[];
}

/** Action mạnh hơn theo thứ tự trong RETRY_ACTIONS */
const strongerAction = (a: RetryAction, b: RetryAction): RetryAction =>
    RETRY_ACTIONS.indexOf(a) >= RETRY_ACTIONS.indexOf(b) ? a : b;

/**
 * Lỗi của bước `step` có được retry không (mục 3.3 của spec).
 * Chỉ retry khi **mọi** mã lỗi thật đều khớp một dòng của bảng (bước + mã + status nếu dòng có khai báo).
 * Response thành công, lỗi không có mã, hoặc có mã không khớp → null.
 */
export function retryDecisionOf(
    step: string,
    res: Pick<ApiResponse<unknown>, 'result' | 'status' | 'error'>,
    table: readonly RetryableError[],
): RetryDecision | null {
    if (res.result === 'Succeeded') return null;
    const codes = errorCodesOf(res);
    if (codes.length === 0) return null;

    const rows = codes.map((code) =>
        table.find((r) => r.step === step && r.code === code && (!r.status || r.status.includes(Number(res.status)))),
    );
    if (rows.some((r) => !r)) return null;

    const action = (rows as RetryableError[]).map((r) => r.action).reduce(strongerAction);
    return { action, codes };
}

/** Offset ngày của lượt (1-based); thiếu phần tử thì dùng phần tử cuối */
export const dateShiftOf = (attempt: number, shifts: readonly number[]): number =>
    shifts.length === 0 ? 0 : shifts[Math.min(Math.max(attempt, 1), shifts.length) - 1];

// =====================================================================
// KHỚP BOOKING THÀNH CÔNG VỚI CHẶNG (mục 3.4 của spec)
// =====================================================================

/** Chặng của request trong lượt đang chạy, giữ tripIndex gốc của scenario */
export interface LegRef {
    tripIndex: number;
    originLocationCode: string;
    destinationLocationCode: string;
    /** YYYY-MM-DD */
    departureDate: string;
}

type ItineraryLike = {
    segments?: { departure?: { iataCode?: string; at?: string }; arrival?: { iataCode?: string } }[];
};

/** Khoá tuyến + ngày: `SGN-HAN-2026-12-27` */
export const legKeyOf = (origin: string, destination: string, date: string): string =>
    `${origin}-${destination}-${date.slice(0, 10)}`;

/** Khoá của itinerary: điểm đi của segment đầu, điểm đến của segment cuối, ngày đi (giờ địa phương) */
export function itineraryKeyOf(itinerary: ItineraryLike): string | undefined {
    const segments = itinerary.segments ?? [];
    const first = segments[0];
    const last = segments[segments.length - 1];
    const origin = first?.departure?.iataCode;
    const destination = last?.arrival?.iataCode;
    const at = first?.departure?.at;
    if (!origin || !destination || !at) return undefined;
    return legKeyOf(origin, destination, at);
}

/** Itinerary của booking đã khớp với chặng nào */
export interface MatchedItinerary {
    tripIndex: number;
    bookingIndex: number;
    pnrNumber?: string;
    itinerary: ItineraryLike;
}

export type FailedLegsResult =
    | { ok: true; failed: number[]; matched: MatchedItinerary[] }
    | { ok: false; reason: string };

/**
 * Chặng nào không có trong các booking thành công thì là chặng lỗi.
 * Không đoán: itinerary thiếu dữ liệu, không khớp chặng nào hoặc khớp nhiều chặng → ok: false kèm lý do (tiếng Anh).
 * `failed` có thể rỗng; validator quyết định đó là lỗi hay không.
 */
export function failedLegsOf(legs: LegRef[], bookings: FO_MODELS.Booking[]): FailedLegsResult {
    const matched: MatchedItinerary[] = [];

    for (const [bi, booking] of bookings.entries()) {
        const itineraries = toArray(booking.flightInfo).flatMap((f) => (f.itineraries ?? []) as ItineraryLike[]);
        for (const [ii, itinerary] of itineraries.entries()) {
            const tag = `${bookingTag(booking.pnrNumber, bi + 1)} itinerary ${ii + 1}`;
            const key = itineraryKeyOf(itinerary);
            if (!key) return { ok: false, reason: `${tag}: missing departure/arrival/date` };

            const hits = legs.filter(
                (l) => legKeyOf(l.originLocationCode, l.destinationLocationCode, l.departureDate) === key,
            );
            if (hits.length === 0) return { ok: false, reason: `${tag}: ${key} matches no requested leg` };
            if (hits.length > 1) return { ok: false, reason: `${tag}: ${key} matches several legs` };
            matched.push({ tripIndex: hits[0].tripIndex, bookingIndex: bi + 1, pnrNumber: booking.pnrNumber ?? undefined, itinerary });
        }
    }

    const booked = new Set(matched.map((m) => m.tripIndex));
    return { ok: true, failed: legs.map((l) => l.tripIndex).filter((t) => !booked.has(t)), matched };
}
