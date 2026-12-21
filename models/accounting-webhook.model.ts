import type { BookingRetrieveResponse } from './booking-retrieve.model';

/** Path API hub gọi sang service kế toán (evc-accounting) sau khi xuất / đổi vé */
export const ACCOUNTING_ISSUE_PATH = '/api/accounting/webhook/issue';
/** event của log API hub cho lần gọi đó, có cùng traceId với request đổi vé */
export const ACCOUNTING_SYNC_EVENT = 'accounting_transaction_sync';
/** eventType trong body khi đổi vé */
export const EXCHANGE_EVENT_TYPE = 'EXCHANGE_TICKET';
export const ACCOUNTING_SOURCE = 'FLIGHT_HUB';
/** Nhãn của bước kiểm webhook: log in "10 kibana logs accounting webhook" */
export const ACCOUNTING_CHECK_LABEL = 'accounting webhook';

/** Một lần gọi webhook đọc từ log của service kế toán */
export interface AccountingCall {
    /** HTTP status service kế toán trả về */
    httpStatus?: number;
    body: AccountingIssueRequest;
}

/**
 * Log của service kế toán cho một lần gọi webhook, không kèm body: dùng khi body quá lớn (lưu ở MinIO, không có trong Kibana).
 * traceId là của service kế toán (khác API hub), cũng là tên file body trên MinIO: in ra để tra tay.
 */
export interface AccountingCallRef {
    traceId?: string;
    httpStatus?: number;
    /** Cỡ body; log API hub cùng lần gọi có cùng giá trị, dùng để ghép */
    requestSizeBytes?: number | string;
    '@timestamp'?: string;
}

/** request_body của ACCOUNTING_ISSUE_PATH */
export interface AccountingIssueRequest {
    eventId?: string;
    timestamp?: string;
    eventType?: string;
    source?: string;
    orderNumber?: string;
    /** Booking sau khi đổi; riêng giá trong flightInfo là phần chênh lệch phải thu (giá mới − giá cũ) */
    payload?: BookingRetrieveResponse;
}
