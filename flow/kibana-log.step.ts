import type { KibanaLogService } from '../services/kibana-log.service';
import type { KibanaLogValidator } from '../validators/kibana-log.validator';
import type { AccountingWebhookValidator } from '../validators/accounting-webhook.validator';
import type { ApiRecorder } from '../core/api-recorder';
import type { ExchangeIssueBookingResponse, PricingExchangeIssueBookingResponse } from '../models/exchange-issue-booking.model';
import { ACCOUNTING_CHECK_LABEL, EXCHANGE_EVENT_TYPE } from '../models/accounting-webhook.model';
import { logger } from '../utils/logger';

/** null: chưa cấu hình Kibana trong .env, bỏ qua kiểm tra log */
export type KibanaLogApi = {
    service: KibanaLogService;
    validator: KibanaLogValidator;
    accountingValidator: AccountingWebhookValidator;
} | null;

/** Log lên Kibana chậm hơn response: hỏi lại mỗi POLL_INTERVAL_MS, tối đa MAX_WAIT_MS */
const POLL_INTERVAL_MS = 2_000;
const MAX_WAIT_MS = 30_000;

/** Gọi lại fetch tới khi done(kết quả) hoặc hết MAX_WAIT_MS; trả kết quả cuối, nơi gọi tự kiểm đã đủ chưa */
async function pollLogs<T>(fetch: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
    const deadline = Date.now() + MAX_WAIT_MS;
    let value = await fetch();
    while (!done(value) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        value = await fetch();
    }
    return value;
}

/** Không đọc được Kibana thì chỉ warn, vì không phải lỗi của API */
async function warnOnKibanaError(context: object, fn: () => Promise<void>): Promise<void> {
    try {
        await fn();
    } catch (e) {
        logger.warn('[KIBANA] Log not checked', { ...context, error: e instanceof Error ? e.message : String(e) });
    }
}

/**
 * Kiểm webhook kế toán API hub gọi sau khi đổi vé (chạy nền, log lên sau response vài giây).
 * 1. Log API hub (cùng traceId): có gọi đúng một lần, thành công.
 * 2. Log của service kế toán (traceId khác, ghép theo PNR): request_body khớp kết quả đổi vé.
 *    Log API hub không giữ body này (chuyển sang MinIO). Body quá lớn thì log kế toán cũng không giữ: chỉ warn.
 */
export async function checkExchangeAccounting(
    api: KibanaLogApi,
    recorder: ApiRecorder,
    pnrNumber: string,
    traceId: string,
    exchanged: ExchangeIssueBookingResponse,
    pricing: PricingExchangeIssueBookingResponse,
): Promise<void> {
    if (!api || !traceId) return;
    const context = { step: 'accounting webhook', pnrNumber, traceId };
    await warnOnKibanaError(context, async () => {
        const { service, validator, accountingValidator } = api;
        const logs = await pollLogs(
            () => service.findByTraceId(traceId),
            (found) => accountingValidator.syncLogsOf(found).length > 0,
        );
        // Chưa có cả log của request đổi vé: Kibana chậm, chưa kết luận được là không gọi kế toán
        if (!validator.isComplete(logs)) {
            logger.warn('[KIBANA] Accounting webhook not checked: API log not found', context);
            return;
        }
        const syncLogs = accountingValidator.syncLogsOf(logs);
        accountingValidator.validateCalledOnce(pnrNumber, traceId, syncLogs);
        const calledAt = syncLogs[0]?.['@timestamp'];
        if (!calledAt) return;

        const newPnr = exchanged.newBooking?.pnrNumber ?? pnrNumber;
        const calls = await pollLogs(
            () => service.findAccountingCalls(newPnr, EXCHANGE_EVENT_TYPE, calledAt),
            (found) => found.length > 0,
        );
        if (calls.length === 0) {
            // Body quá lớn không có eventId trên Kibana: in HTTP + traceId của service kế toán (tên file body trên MinIO) để tra tay
            const ref = accountingValidator.matchCallRef(syncLogs[0], await service.findAccountingCallRefs(calledAt));
            if (ref?.traceId) recorder.setCheckResult({ http: ref.httpStatus, id: `${ref.traceId} (accounting traceId, body in MinIO)` });
            logger.warn('[KIBANA] Accounting body not checked: not in Kibana (large bodies are stored in MinIO)', {
                ...context,
                accountingTraceId: ref?.traceId,
            });
            return;
        }
        const { httpStatus, body } = calls[0];
        // Ghi cho log trước khi assert: kiểm body fail vẫn có eventId để tra
        recorder.setCheckResult({ http: httpStatus, id: body.eventId });
        accountingValidator.validateExchangeBody(pnrNumber, body, exchanged, pricing);
    });
}

/**
 * Bước riêng kiểm webhook kế toán sau khi đổi vé. Lỗi là expect.soft nên không che lỗi của các bước trước.
 * Chưa cấu hình Kibana hoặc response đổi vé không có traceId thì không tạo bước.
 */
export async function accountingLogStep(
    api: KibanaLogApi,
    recorder: ApiRecorder,
    title: string,
    pnrNumber: string,
    traceId: string,
    exchanged: ExchangeIssueBookingResponse,
    pricing: PricingExchangeIssueBookingResponse,
): Promise<void> {
    if (!api || !traceId) return;
    await recorder.step(
        title,
        () => recorder.subStep(ACCOUNTING_CHECK_LABEL, 1, () => checkExchangeAccounting(api, recorder, pnrNumber, traceId, exchanged, pricing)),
        { checkOnly: true },
    );
}
