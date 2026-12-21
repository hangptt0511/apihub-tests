import { ENDPOINTS } from '../core/endpoints';
import type { KibanaClient } from '../core/kibana-client';
import { ACCOUNTING_ISSUE_PATH, type AccountingCall, type AccountingCallRef, type AccountingIssueRequest } from '../models/accounting-webhook.model';
import { BACKEND_LOG_TYPE, LOG_FIELDS, type ApiLog, type KibanaSearchResponse } from '../models/kibana.model';

/** Tra log của API hub trên Kibana */
export class KibanaLogService {
    constructor(
        private readonly client: KibanaClient,
        private readonly index: string,
    ) { }

    /** Mọi log có đúng traceId, cũ trước mới sau */
    findByTraceId(traceId: string): Promise<ApiLog[]> {
        return this.search<ApiLog>(LOG_FIELDS, { term: { 'traceId.keyword': traceId } });
    }

    /**
     * Các lần gọi webhook kế toán nhận được cho một PNR (HTTP status + body), lấy từ log của service kế toán (traceId riêng, không trùng API hub).
     * `calledAt`: giờ log API hub gọi webhook; chỉ tìm quanh giờ này vì một PNR có thể đổi vé nhiều lần.
     * Body quá lớn không nằm trong log nên không có trong kết quả.
     */
    async findAccountingCalls(pnrNumber: string, eventType: string, calledAt: string): Promise<AccountingCall[]> {
        const logs = await this.search<{ request_body?: string; status_code?: number }>(['request_body', 'status_code'], {
            bool: {
                filter: [
                    { term: { 'uri.keyword': ACCOUNTING_ISSUE_PATH } },
                    { term: { 'log_type.keyword': BACKEND_LOG_TYPE } },
                    { match_phrase: { request_body: pnrNumber } },
                    { range: { '@timestamp': { gte: `${calledAt}||-15s`, lte: `${calledAt}||+15s` } } },
                ],
            },
        });
        return logs
            .map((log): AccountingCall => ({
                httpStatus: log.status_code,
                body: JSON.parse(log.request_body ?? '{}') as AccountingIssueRequest,
            }))
            .filter(({ body }) => body.eventType === eventType && body.payload?.pnrNumber === pnrNumber);
    }

    /**
     * Log của service kế toán cho mọi lần gọi webhook quanh calledAt, không lấy body (body quá lớn không có trong Kibana,
     * nên không lọc được theo PNR). Nơi gọi tự ghép với log API hub.
     */
    async findAccountingCallRefs(calledAt: string): Promise<AccountingCallRef[]> {
        const logs = await this.search<{ traceId?: string; status_code?: number; request_size_bytes?: number | string; '@timestamp'?: string }>(
            ['traceId', 'status_code', 'request_size_bytes', '@timestamp'],
            {
                bool: {
                    filter: [
                        { term: { 'uri.keyword': ACCOUNTING_ISSUE_PATH } },
                        { term: { 'log_type.keyword': BACKEND_LOG_TYPE } },
                        { range: { '@timestamp': { gte: `${calledAt}||-15s`, lte: `${calledAt}||+15s` } } },
                    ],
                },
            },
        );
        return logs.map((log) => ({
            traceId: log.traceId,
            httpStatus: log.status_code,
            requestSizeBytes: log.request_size_bytes,
            '@timestamp': log['@timestamp'],
        }));
    }

    private async search<T>(fields: readonly string[], query: object): Promise<T[]> {
        const res = await this.client.post<KibanaSearchResponse<T>>(ENDPOINTS.KIBANA.SEARCH, {
            params: {
                index: this.index,
                body: { size: 200, _source: fields, sort: [{ '@timestamp': 'asc' }], query },
            },
        });
        return res.rawResponse.hits.hits.map((hit) => hit._source);
    }
}
