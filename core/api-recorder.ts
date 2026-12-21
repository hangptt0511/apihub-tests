// core/api-recorder.ts
import { test, type TestInfo } from '@playwright/test';
import { ApiError } from './api-error';
import { ApiResponse } from './types';
import {
    AdapterOutput,
    CallRecord,
    CheckResult,
    ExpectedError,
    NotCalledStep,
    TestLogAdapter,
    TestOutcome,
    attemptSuffix,
    firstLine,
    formatTestLog,
    StepPosition,
    stepNameOf,
    stepNoOf,
} from '../utils/test-log.util';

/** Dòng `in` / `out` của log; là hàm để lỗi lúc dựng chuỗi không làm hỏng test */
export type LogLines = () => string[];

/** Tuỳ chọn của recorder.call */
export interface CallOptions {
    /** Tên bước; mặc định là bước đang chạy của recorder.step. Khác bước đang chạy thì throw */
    step?: string;
    /** HTTP status mong đợi, mặc định expected.status hoặc 200 */
    expectedHttp?: number;
    /** Kỳ vọng lỗi (Spec B): in dòng expect / actual khi fail */
    expected?: ExpectedError;
    /** Dữ liệu chính gửi lên, in dòng `in` dưới hàng khi test fail. Không đưa payload, token, session key, tên khách */
    input?: LogLines;
}

/** Path của URL (bỏ origin và query) để log không lộ host hay tham số */
const pathOf = (url: string): string => {
    try {
        return new URL(url, 'http://localhost').pathname;
    } catch {
        return url.split('?')[0];
    }
};

/** Dữ liệu chỉ để in log: thiếu field thì ghi lỗi vào dòng log, không throw */
const safeLines = (build: LogLines): string[] => {
    try {
        return build();
    } catch (e) {
        return [`log error: ${firstLine(messageOfThrown(e))}`];
    }
};

/** Phần TestInfo mà flush cần */
export type FlushInfo = Pick<TestInfo, 'title' | 'status' | 'expectedStatus' | 'errors' | 'annotations'>;

interface StepState extends StepPosition {
    /** Tiêu đề hiển thị không có số ('Seat offers'), dùng dựng tiêu đề bước con */
    displayName: string;
    /** Số bước con đã mở trong bước này */
    subCount: number;
    /** Bước (hoặc bước con bên trong) đã fail */
    failed?: boolean;
    /** Số lần gọi khi bước bắt đầu */
    callsBefore: number;
    /** Số lần gọi khi bước kết thúc; chưa có = bước đang chạy */
    callsAfter?: number;
}

/** Message của một lỗi trong testInfo.errors (chưa cắt) */
const messageOfTestError = (e: { message?: string; value?: string }): string => e.message ?? e.value ?? '';
/** Message của lỗi bị throw (chưa cắt) */
const messageOfThrown = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Ghi lại từng lần gọi API của một test và dựng log kết quả (specs/test-logging.md).
 * Flow chạy mỗi bước bằng `step(tên, fn)` và gọi API bằng `call(fn, opts)`.
 * Fixture gọi `flush(testInfo)` ở teardown để lấy chuỗi log.
 */
export class ApiRecorder {
    private readonly calls: CallRecord[] = [];
    /** Bước đang chạy; còn giữ khi test timeout giữa bước */
    private current?: StepState;
    /** Bước con đang chạy (recorder.subStep) trong bước hiện tại */
    private currentSub?: StepState;
    /** Mọi bước đã mở, theo thứ tự; dùng in hàng skip cho bước không gọi API */
    private readonly steps: StepState[] = [];
    /** Bước fail đầu tiên (throw hoặc làm tăng testInfo.errors) */
    private failedStep?: StepState;
    private adapter?: TestLogAdapter;
    /** Ghi chú in cuối dòng pass */
    private readonly passNotes: string[] = [];
    private expected?: ExpectedError;
    /** Hàng (order) của lần gọi khai báo `expected` */
    private expectedOrder?: number;

    /** Lượt chạy hiện tại của flow; undefined = flow không retry */
    private attempt?: number;

    /** Bước (con) fail trước khi kịp gọi API: in hàng NOT CALLED kèm lỗi (specs/test-logging.md mục 4.5) */
    private readonly notCalled: NotCalledStep[] = [];
    /** testInfo.errors[0..claimedUpTo) đã gắn vào một bước; bước cha không lấy lại lỗi của bước con */
    private claimedUpTo = 0;
    /** Dòng đầu message của lỗi throw đã gắn vào bước: bước cha / flush không gắn lại */
    private readonly claimedThrown = new Set<string>();

    /** Flow đăng ký adapter để cung cấp id, name, tóm tắt pass và dòng thêm khi fail */
    useAdapter(adapter: TestLogAdapter): void {
        this.adapter = adapter;
    }

    /**
     * Flow chạy lại các bước (retry đổi dữ liệu) báo lượt đang chạy, từ 1.
     * Lượt > 1: tiêu đề bước trong report và tên bước trong log thêm hậu tố `[attempt n]`.
     * undefined: flow chạy xong vòng retry, các bước sau (ticket, cancel) không có hậu tố.
     */
    setAttempt(attempt: number | undefined): void {
        this.attempt = attempt;
    }

    /**
     * Đánh dấu lần gọi vừa ghi là lỗi đã được retry: bảng in RETRIED, dòng FAILED không chọn lần gọi này.
     * Gọi ngay sau recorder.call của lần gọi lỗi mà flow quyết định chạy lại.
     */
    markLastCallRetried(): void {
        const last = this.calls[this.calls.length - 1];
        if (last) last.retried = true;
    }

    /**
     * Khai báo kỳ vọng lỗi cho lần gọi vừa ghi, khi chỉ biết sau khi có response (lỗi kỳ vọng có thể đến ở bước này
     * hoặc bước sau). Cùng tác dụng với `recorder.call(fn, { expected })`.
     */
    markLastCallExpected(expected: ExpectedError): void {
        const last = this.calls[this.calls.length - 1];
        if (!last) return;
        last.expectedHttp = expected.status;
        this.expected = expected;
        this.expectedOrder = last.order;
    }

    /**
     * Ghi giá trị lấy ra từ lần gọi vừa xong để dùng cho bước sau: in dòng `out` dưới hàng khi test fail.
     * Gọi trước các assert để kiểm tra fail vẫn còn dữ liệu. Gọi nhiều lần thì nối thêm dòng.
     */
    addOutput(output: LogLines): void {
        const last = this.calls[this.calls.length - 1];
        if (last) last.output = [...(last.output ?? []), ...safeLines(output)];
    }

    /**
     * Ghi cảnh báo của lần gọi vừa xong: kiểm tra lệch nhưng không đánh fail (validator trả về danh sách message).
     * Log in hàng của lần gọi này kèm message như khối fail, cả khi test pass.
     */
    addWarnings(warnings: string[]): void {
        const last = this.calls[this.calls.length - 1];
        if (last && warnings.length > 0) last.warnings = [...(last.warnings ?? []), ...warnings];
    }

    /**
     * Ghi chú in cuối dòng pass, dùng khi kết quả pass có nhiều nhánh cần phân biệt (ví dụ void flow:
     * void được, hay bị từ chối đúng kỳ vọng). Test fail không in.
     */
    addPassNote(note: string): void {
        this.passNotes.push(note);
    }

    /**
     * Ghi kết quả của bước checkOnly đang chạy: log in http và id (ví dụ eventId của webhook) thay cho `CHECK ONLY`.
     * Gọi trước các assert để kiểm tra fail vẫn còn id tra cứu.
     */
    setCheckResult(result: CheckResult): void {
        // Bước con fail thì hàng log lấy từ bước con, không fail thì lấy từ bước cha
        for (const state of [this.current, this.currentSub]) {
            if (state?.checkOnly) state.checkResult = result;
        }
    }

    /**
     * Chạy một bước của flow, bọc test.step.
     * `title` là tên bước đánh số ('4. Confirm price'); tên bước trong log suy ra bằng stepNameOf.
     * `checkOnly`: bước chỉ kiểm tra, không gọi API; log in `CHECK ONLY` thay cho `SKIP` / `NOT CALLED`,
     * hoặc http + id nếu bước gọi setCheckResult.
     */
    async step<T>(title: string, fn: () => Promise<T>, { checkOnly }: { checkOnly?: boolean } = {}): Promise<T> {
        const state: StepState = {
            step: stepNameOf(title),
            stepNo: stepNoOf(title),
            displayName: title.replace(/^\s*\d+\.\s*/, '').trim(),
            subCount: 0,
            callsBefore: this.calls.length,
            attempt: this.attempt,
            checkOnly,
        };
        this.current = state;
        this.steps.push(state);
        try {
            return await this.track(state, () => test.step(`${title}${attemptSuffix(state.attempt)}`, fn));
        } finally {
            this.current = undefined;
        }
    }

    /**
     * Chạy một phần của bước hiện tại (một chặng, một PNR) và gắn nhãn cho lần gọi bên trong.
     * `label`: nhãn ngắn của phần đó (chặng 'D' / 'R' / 'F1', PNR). `total`: số phần của bước.
     * - total > 1: bọc test.step con '<n>.<k> <Tên> <nhãn>' ('2.2 Seat offers R'), log in '2.2 seat offers R'.
     * - total = 1: không tạo bước con, không đánh số con; log in '<n> <tên> <nhãn>' ('6 retrieve booking ABC123'),
     *   HTML report chỉ có bước '<n>. <Tên>'.
     * Phải gọi bên trong recorder.step, không lồng nhau.
     */
    async subStep<T>(label: string, total: number, fn: () => Promise<T>): Promise<T> {
        const parent = this.current;
        if (!parent) throw new Error('[ApiRecorder] recorder.subStep must be called inside recorder.step');
        if (this.currentSub) throw new Error('[ApiRecorder] recorder.subStep cannot be nested');

        parent.subCount += 1;
        const numbered = total > 1;
        const state: StepState = {
            step: parent.step,
            stepNo: parent.stepNo,
            subNo: numbered ? parent.subCount : undefined,
            label,
            displayName: parent.displayName,
            subCount: 0,
            callsBefore: this.calls.length,
            attempt: parent.attempt,
            checkOnly: parent.checkOnly,
        };
        const no = state.stepNo !== undefined ? `${state.stepNo}.${state.subNo} ` : '';
        this.currentSub = state;
        // Bước checkOnly một phần: hàng log lấy từ bước cha khi không fail, vẫn phải có nhãn
        if (parent.checkOnly && !numbered) parent.label = label;
        try {
            return await this.track(state, () =>
                numbered ? test.step(`${no}${state.displayName} ${label}${attemptSuffix(state.attempt)}`, fn) : fn(),
            );
        } finally {
            this.currentSub = undefined;
        }
    }

    /**
     * Gọi API và ghi lại http, traceId, error.code, error.data. Trả về response nguyên bản.
     * fn throw thì ghi hàng ERR rồi throw lại.
     */
    async call<TData>(fn: () => Promise<ApiResponse<TData>>, opts: CallOptions = {}): Promise<ApiResponse<TData>> {
        const step = this.resolveStep(opts.step);
        if (opts.expected) this.expected = opts.expected;

        const pos = this.currentSub ?? this.current;
        const record: Omit<CallRecord, 'order'> = {
            step,
            stepNo: pos?.stepNo,
            subNo: pos?.subNo,
            label: pos?.label,
            attempt: pos?.attempt,
            http: 'ERR',
            traceId: '',
            expectedHttp: opts.expectedHttp ?? opts.expected?.status ?? 200,
            input: opts.input && safeLines(opts.input),
        };

        try {
            const res = await fn();
            record.http = Number(res.status);
            record.traceId = res.traceId ?? '';
            record.errorCode = res.error?.code ?? null;
            record.errorData = res.error?.data ?? null;
            return res;
        } catch (e) {
            if (e instanceof ApiError && e.status === 0) {
                // Ghi kèm method + path: lỗi có thể đến từ lần gọi lấy token (SessionManager) bên trong fn,
                // không phải API của bước đang chạy
                const message = typeof e.response === 'string' ? e.response : e.message;
                record.networkMessage = `${e.method} ${pathOf(e.url)}: ${message}`;
            } else {
                record.thrownMessage = e instanceof Error ? e.message : String(e);
            }
            throw e;
        } finally {
            const order = this.calls.length + 1;
            this.calls.push({ order, ...record });
            // Dòng actual phải lấy đúng lần gọi đã khai báo kỳ vọng
            if (opts.expected) this.expectedOrder = order;
        }
    }

    /** Dựng chuỗi log của test: pass 1 dòng, fail 1 khối. Không tự in */
    flush(testInfo: FlushInfo): string {
        const passed = testInfo.status === testInfo.expectedStatus;

        // Lỗi chưa gắn vào bước nào: timeout giữa bước, hoặc lỗi throw của bước đã gắn (lọc theo dòng đầu)
        const unclaimed = testInfo.errors
            .slice(this.claimedUpTo)
            .map(messageOfTestError)
            .filter((m) => !this.claimedThrown.has(firstLine(m)));
        const running = this.currentSub ?? this.current;
        let looseErrors: string[] = [];
        if (!passed && unclaimed.length > 0) {
            if (running) {
                // Bước đang chạy (timeout): gắn như bước kết thúc lúc này
                this.markFailed(running);
                this.assignFailures(running, unclaimed, this.calls.length);
            } else {
                looseErrors = unclaimed;
            }
        }

        const outcome: TestOutcome = {
            id: testInfo.title,
            passed,
            failedStep: this.failedStep ?? this.currentSub ?? this.current,
            // Bước đã xong, không gọi API, không fail (ví dụ scenario không chọn ghế): in hàng skip
            skippedSteps: this.steps.filter(
                (s) => s.callsAfter === s.callsBefore && !s.failed && s !== this.current,
            ),
            notCalledSteps: this.notCalled.map((n) => ({ ...n, failures: this.shortenFailures(n.failures, n) })),
            errorMessage: testInfo.errors[0] ? messageOfTestError(testInfo.errors[0]) : undefined,
            looseErrors,
            expected: this.expected,
            expectedOrder: this.expectedOrder,
            // test.skip lúc chạy: Playwright lưu lý do vào annotation type 'skip'
            ...(testInfo.status === 'skipped' && {
                skipReason: testInfo.annotations.find((a) => a.type === 'skip')?.description ?? '',
            }),
        };

        let adapterOutput: AdapterOutput | undefined;
        try {
            adapterOutput = this.adapter?.output(passed);
        } catch (e) {
            // Adapter lỗi không được làm mất log của test
            adapterOutput = {
                id: testInfo.title,
                name: '',
                passSummary: '',
                failLines: [`adapter error: ${firstLine(e instanceof Error ? e.message : String(e))}`],
            };
        }
        if (passed && adapterOutput && this.passNotes.length > 0) {
            adapterOutput = { ...adapterOutput, passSummary: [adapterOutput.passSummary, ...this.passNotes].filter(Boolean).join(' ') };
        }
        const calls = this.calls.map((c) => (c.failures ? { ...c, failures: this.shortenFailures(c.failures, c) } : c));
        return formatTestLog(calls, outcome, adapterOutput);
    }

    /** Rút gọn dòng lỗi dưới hàng qua adapter (TestLogAdapter.shortenFailure). Adapter lỗi thì giữ nguyên dòng */
    private shortenFailures(failures: string[], row: StepPosition): string[] {
        const shorten = this.adapter?.shortenFailure?.bind(this.adapter);
        if (!shorten) return failures;
        return failures.map((m) => {
            const line = firstLine(m);
            try {
                return shorten(line, row) || line;
            } catch {
                return line;
            }
        });
    }

    // ---------------------------------------------------------------------

    /**
     * Chạy fn, ghi callsAfter và đánh dấu fail nếu fn throw hoặc làm tăng testInfo.errors (expect.soft).
     * Bước con kết thúc trước bước cha nên được đánh dấu trước: dòng FAILED chỉ đúng bước con.
     * Mọi lỗi phát sinh trong bước (soft + throw) gắn vào lần gọi cuối của bước, hoặc hàng NOT CALLED (mục 4.5).
     */
    private async track<T>(state: StepState, fn: () => Promise<T>): Promise<T> {
        const errors = test.info().errors;
        const errorsBefore = errors.length;
        let thrown: string | undefined;
        try {
            return await fn();
        } catch (e) {
            state.callsAfter = this.calls.length;
            this.markFailed(state);
            const message = messageOfThrown(e);
            // Lỗi của bước con lan ra bước cha: chỉ gắn một lần
            if (!this.claimedThrown.has(firstLine(message))) {
                this.claimedThrown.add(firstLine(message));
                thrown = message;
            }
            throw e;
        } finally {
            state.callsAfter = this.calls.length;
            if (errors.length > errorsBefore) this.markFailed(state);
            // Lỗi soft của bước con đã được bước con lấy
            const soft = errors.slice(Math.max(errorsBefore, this.claimedUpTo)).map(messageOfTestError);
            this.claimedUpTo = Math.max(this.claimedUpTo, errors.length);
            const failures = thrown !== undefined ? [...soft, thrown] : soft;
            if (failures.length > 0) this.assignFailures(state, failures, state.callsAfter);
        }
    }

    /** Gắn lỗi vào lần gọi cuối của bước (con) trong khoảng callsBefore..callsAfter; chưa gọi API thì hàng NOT CALLED */
    private assignFailures(state: StepState, failures: string[], callsAfter: number): void {
        const stepCalls = this.calls.slice(state.callsBefore, callsAfter);
        const last = stepCalls[stepCalls.length - 1];
        if (last) {
            last.failures = [...(last.failures ?? []), ...failures];
            return;
        }
        const existing = this.notCalled.find((n) => n.callsBefore === state.callsBefore && n.step === state.step
            && n.subNo === state.subNo && n.label === state.label && n.attempt === state.attempt);
        if (existing) {
            existing.failures.push(...failures);
            return;
        }
        this.notCalled.push({
            step: state.step,
            stepNo: state.stepNo,
            subNo: state.subNo,
            label: state.label,
            attempt: state.attempt,
            checkOnly: state.checkOnly,
            checkResult: state.checkResult,
            callsBefore: state.callsBefore,
            failures: [...failures],
        });
    }

    private markFailed(state: StepState): void {
        state.failed = true;
        this.failedStep ??= state;
    }

    private resolveStep(step: string | undefined): string {
        if (!this.current) {
            if (!step) {
                throw new Error('[ApiRecorder] recorder.call outside recorder.step must pass opts.step');
            }
            return step;
        }
        if (step !== undefined && step !== this.current.step) {
            throw new Error(
                `[ApiRecorder] opts.step "${step}" differs from the running step "${this.current.step}". Remove opts.step or fix the step name`,
            );
        }
        return this.current.step;
    }
}
