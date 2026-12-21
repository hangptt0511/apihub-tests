// data/booking-retry.data.ts
import type { RetryableError } from '../utils/booking-retry.util';

/**
 * Bảng lỗi được retry. Thêm lỗi mới chỉ cần thêm một dòng, không sửa flow.
 * Lỗi không có trong bảng (5xx, reason lạ, lỗi không có mã) thì fail ngay.
 */
export const RETRYABLE_ERRORS: readonly RetryableError[] = [
    // Session search hết hạn giữa chừng: search lại là đủ
    { step: 'create booking', status: [408], code: 'GNR_FLIGHT_SESSION_KEY_EXPIRED', action: 'RESEARCH' },
    // Hạng vé đã hết: 400 khi đứng một mình, 422 khi bọc trong FLIGHT_BOOKING_SomeBookingNotSuccess
    { step: 'create booking', status: [400, 422], code: 'FLIGHT_BOOKING_OutOfFare', action: 'CHANGE_OFFER' },
    // Hạng vé đã hết ngay từ bước confirm price: đổi offer như create booking
    { step: 'confirm price', status: [400], code: 'FLIGHT_BOOKING_OutOfFare', action: 'CHANGE_OFFER' },
];

/** Tổng số lượt chạy booking flow, gồm lượt đầu */
export const MAX_ATTEMPTS = 3;

/** Số ngày dời ngày bay của từng lượt (phần tử i cho lượt i + 1); thiếu phần tử thì dùng phần tử cuối */
export const DATE_SHIFT_DAYS: readonly number[] = [0, 1, 3];

/** Exchange flow: số ngày dời so với ngày bay của vé gốc khi tìm chuyến mới, thử lần lượt đến khi có chuyến */
export const EXCHANGE_DATE_SHIFT_DAYS: readonly number[] = [1, 2, 3];

/** Số chuyến ứng viên tối đa của mỗi chặng trong một response Search */
export const MAX_OFFER_CANDIDATES = 3;
