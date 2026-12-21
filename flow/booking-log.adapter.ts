// flow/booking-log.adapter.ts
/**
 * Adapter log của flow booking (specs/test-logging.md mục 6.1, specs/flows/booking.md mục 10.5).
 * Hàm thuần: không đọc env, không import fixture hay Playwright. Seed do flow truyền vào.
 */
import type { BookingScenario } from '../data/booking.data';
import type { ApiResponse } from '../core/types';
import type * as FO_MODELS from '../models/flight-order.model';
import { ACCOUNTING_CHECK_LABEL } from '../models/accounting-webhook.model';
import { formatExpected, type AdapterOutput, type StepPosition, type TestLogAdapter } from '../utils/test-log.util';
import { bookingTag } from '../utils/flight.utils';

/** Lý do một lượt retry: chỉ mã (mã lỗi API hoặc DATA_RETRY_CODES), chặng và offset ngày */
export interface RetryInfo {
    codes: string[];
    /** Chặng gây retry (D, R, F1...) */
    legs: string[];
    /** Offset ngày của lượt vừa thất bại */
    shift: number;
}

export interface BookingLogAdapter extends TestLogAdapter {
    /**
     * Flow gọi ngay sau mỗi lần Create booking, trước mọi kiểm tra, với mọi status.
     * Gọi nhiều lần (retry) thì giữ hết: log in PNR / order của mọi lần gọi.
     */
    setBookingResponse(res: ApiResponse<FO_MODELS.SuccessBooking>): void;
    /** Flow gọi khi quyết định chạy lượt mới: `attempt` là lượt vừa thất bại */
    addRetry(attempt: number, info: RetryInfo): void;
}

const LABEL_WIDTH = 8;
const line = (label: string, value: string): string => `${label.padEnd(LABEL_WIDTH)}${value}`;
const orDash = (value: unknown): string => (value === undefined || value === null || value === '' ? '-' : String(value));

export function createBookingLogAdapter(scenario: BookingScenario): BookingLogAdapter {
    const bookingResponses: ApiResponse<FO_MODELS.SuccessBooking>[] = [];
    const retries: ({ attempt: number } & RetryInfo)[] = [];

    const bookings = () => bookingResponses.flatMap((r) => r.data?.bookings ?? []);
    const orderNumbers = (): string => {
        const orders = [...new Set(bookingResponses.map((r) => r.data?.orderNumber).filter((o): o is string => !!o))];
        return orders.length > 0 ? orders.join(',') : '-';
    };
    /** Dòng pass: gộp mã trùng, ví dụ "retry: 2 (EMPTY_SEAT_MAP x2)" */
    const retrySummary = (): string => {
        if (retries.length === 0) return '';
        const counts = new Map<string, number>();
        for (const code of retries.flatMap((r) => r.codes)) counts.set(code, (counts.get(code) ?? 0) + 1);
        const codes = [...counts].map(([code, n]) => (n > 1 ? `${code} x${n}` : code)).join(', ');
        return ` retry: ${retries.length} (${codes})`;
    };
    /** Dòng fail: "attempt 1: EMPTY_SEAT_MAP D (date +0)" */
    const retryLine = (r: { attempt: number } & RetryInfo): string =>
        `attempt ${r.attempt}: ${r.codes.join(', ')}${r.legs.length > 0 ? ` ${r.legs.join(', ')}` : ''} (date +${r.shift})`;

    const passSummary = (): string => {
        if (scenario.expectedResponse) {
            const { status, code, data } = scenario.expectedResponse;
            return `expected ${formatExpected({ status, code, data })}`;
        }
        if (bookingResponses.length > 0) {
            const pnrs = bookings().map((b) => `${orDash(b.pnrNumber)}(${orDash(b.status)})`);
            return `PNR=${pnrs.length > 0 ? pnrs.join(',') : 'none'} order=${orderNumbers()}${retrySummary()}`;
        }
        if (scenario.expectedStatus !== 200) return `expected ${scenario.expectedStatus}`;
        return '';
    };

    const failLines = (): string[] => {
        const lines: string[] = [];
        if (bookingResponses.length > 0) {
            const pnrs = bookings().map((b) => orDash(b.pnrNumber));
            lines.push(`${line('order', orderNumbers())}   pnr: ${pnrs.length > 0 ? pnrs.join(',') : 'none'}`);
        }
        for (const r of retries) lines.push(line('retry', retryLine(r)));
        return lines;
    };

    return {
        setBookingResponse(res) {
            bookingResponses.push(res);
        },
        addRetry(attempt, info) {
            retries.push({ attempt, ...info });
        },
        // Hàng đã có PNR (bước con nhãn PNR): bỏ tag "Booking (<PNR>)" ở đầu dòng lỗi, report giữ nguyên message
        shortenFailure(line: string, row: StepPosition): string {
            if (!row.label) return line;
            // Hàng webhook kế toán: PNR đã có ở dòng order / pnr cuối khối log
            if (row.label === ACCOUNTING_CHECK_LABEL) return line.replace(/^Booking \([^)]*\) accounting (?:body|webhook):?\s+/, '');
            const tag = bookingTag(row.label);
            if (!line.startsWith(tag)) return line;
            return line.slice(tag.length).replace(/^:?\s+/, '');
        },
        output(passed): AdapterOutput {
            return {
                id: scenario.id,
                name: scenario.name,
                passSummary: passed ? passSummary() : '',
                failLines: passed ? [] : failLines(),
            };
        },
    };
}
