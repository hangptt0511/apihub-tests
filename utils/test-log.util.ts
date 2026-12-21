// utils/test-log.util.ts
/**
 * Khung log kết quả test dùng chung cho mọi flow (specs/test-logging.md).
 * Chỉ có kiểu và hàm thuần: không import Playwright, không import gì từ booking,
 * không console.log. Recorder gom dữ liệu, hàm ở đây chỉ dựng chuỗi.
 */

/* ------------------------------------------------------------------ */
/* Kiểu dữ liệu                                                        */
/* ------------------------------------------------------------------ */

/** Một lần gọi API đã ghi lại, theo thứ tự gọi */
export interface CallRecord {
    /** Thứ tự lần gọi, từ 1 (dùng nội bộ, không in) */
    order: number;
    /** Tên bước, ví dụ 'create booking' */
    step: string;
    /** Số bước lấy từ tiêu đề ('5. Create booking' → 5), in ở cột đầu bảng và dòng FAILED. Không có thì in order */
    stepNo?: number;
    /** Số bước con (recorder.subStep), in dạng `<stepNo>.<subNo>` */
    subNo?: number;
    /** Nhãn bước con (chặng 'D' / 'R' / 'F1', PNR), in sau tên bước */
    label?: string;
    /** Lượt chạy của flow khi gọi; lượt > 1 in hậu tố `[attempt n]` */
    attempt?: number;
    /** HTTP status; 'ERR' = không nhận được response (lỗi network hoặc throw khác) */
    http: number | 'ERR';
    /** '' thì in EMPTY */
    traceId: string;
    /** Status mong đợi của lần gọi, mặc định 200 */
    expectedHttp: number;
    errorCode?: string | null;
    errorData?: unknown;
    /** Chỉ khi http = 'ERR' do ApiError status 0 */
    networkMessage?: string;
    /** Chỉ khi http = 'ERR' do throw loại khác (Q16) */
    thrownMessage?: string;
    /** Lần gọi lỗi mà flow đã xử lý bằng cách chạy lại (retry): in nhãn RETRIED, không chọn làm hàng FAILED */
    retried?: boolean;
    /** Message lỗi (chưa cắt) của bước (con) mà lần gọi này là lần gọi cuối: in dưới hàng (mục 5.4 b) */
    failures?: string[];
    /** Dữ liệu chính gửi lên: in dưới hàng, nhãn `in` (mục 5.8) */
    input?: string[];
    /** Giá trị lấy ra cho bước sau: in dưới hàng, nhãn `out` (mục 5.8) */
    output?: string[];
    /** Kiểm tra lệch nhưng không đánh fail: in dưới hàng như dòng lỗi, cả khi test pass (mục 5.9) */
    warnings?: string[];
}

/** Vị trí của một bước / bước con: tên, số bước, số bước con, nhãn */
export interface StepPosition {
    step: string;
    stepNo?: number;
    subNo?: number;
    label?: string;
    /** Lượt chạy của flow (recorder.setAttempt), từ 1. Lượt > 1 in hậu tố `[attempt n]` */
    attempt?: number;
    /** Bước chỉ kiểm tra, vốn không gọi API (ví dụ kiểm log): in `CHECK ONLY` thay cho `SKIP` / `NOT CALLED` */
    checkOnly?: boolean;
    /** Kết quả tìm được của bước checkOnly (recorder.setCheckResult): in http và id thay cho `-` và `CHECK ONLY` */
    checkResult?: CheckResult;
}

/** Lần gọi mà bước checkOnly kiểm tra, ví dụ webhook đọc từ log: HTTP status và id để tra cứu */
export interface CheckResult {
    http?: number;
    /** '' hoặc thiếu thì in EMPTY */
    id?: string;
}

/** Bước (con) fail trước khi kịp gọi API: hàng NOT CALLED trước lần gọi thứ callsBefore + 1, lỗi in dưới hàng */
export interface NotCalledStep extends StepPosition {
    callsBefore: number;
    failures: string[];
}

/** Kỳ vọng lỗi của một lần gọi (khung tự khai báo, không phụ thuộc data/) */
export interface ExpectedError {
    status: number;
    code?: string;
    data?: string[];
}

export interface TestOutcome {
    /** ID dùng khi không có adapter (tiêu đề test) */
    id: string;
    passed: boolean;
    /**
     * Bước fail: số lần gọi khi bước bắt đầu (callsBefore) và khi bước kết thúc (callsAfter).
     * callsAfter undefined = bước chưa kết thúc (timeout giữa bước). failedStep undefined = chưa vào bước nào
     */
    failedStep?: StepPosition & { callsBefore: number; callsAfter?: number };
    /** Bước đã chạy xong mà không gọi API: in hàng `skip` trước lần gọi thứ callsBefore + 1 */
    skippedSteps?: (StepPosition & { callsBefore: number })[];
    /** Bước (con) fail trước khi kịp gọi API */
    notCalledSteps?: NotCalledStep[];
    /** Message lỗi đầu tiên của test (chưa cắt): chỉ in khi khối không có dòng lỗi nào khác */
    errorMessage?: string;
    /** Lỗi không thuộc bước nào (fail ngoài recorder.step, ví dụ setup): in `error <dòng đầu>` sau bảng */
    looseErrors?: string[];
    /** Có khai báo kỳ vọng lỗi (Spec B) */
    expected?: ExpectedError;
    /** Hàng của lần gọi khai báo `expected`; dòng actual lấy lần gọi này, không có thì lấy lần gọi ở dòng FAILED */
    expectedOrder?: number;
    /** Có giá trị (kể cả chuỗi rỗng) = test bị skip lúc chạy: in 1 dòng `⊘ ... | SKIPPED <lý do>` */
    skipReason?: string;
}

export interface AdapterOutput {
    /** ID scenario, ví dụ 'OW_92' */
    id: string;
    /** Mô tả ngắn, ví dụ 'VU OW 1adt+1chd' */
    name: string;
    /** Phần kết quả của dòng pass */
    passSummary: string;
    /** Dòng thêm ở cuối khối fail, đã định dạng sẵn (không gồm thụt đầu dòng) */
    failLines: string[];
}

export interface TestLogAdapter {
    /** Gọi ở flush(), sau khi test kết thúc */
    output(passed: boolean): AdapterOutput;
    /**
     * Rút gọn dòng lỗi in dưới hàng (đã là dòng đầu message), ví dụ bỏ phần ngữ cảnh trùng nhãn của hàng.
     * Chỉ ảnh hưởng khối log, message trong report giữ nguyên. Không khai báo thì in nguyên dòng
     */
    shortenFailure?(line: string, row: StepPosition): string;
}

/* ------------------------------------------------------------------ */
/* Hàm hỗ trợ                                                          */
/* ------------------------------------------------------------------ */

export const MAX_TEXT_LENGTH = 200;
const INDENT = '   ';
const LABEL_WIDTH = 8;
const ID_WIDTH = 6;
const MIN_STEP_WIDTH = 16;

const ANSI_PATTERN = /\u001b\[[0-9;]*[A-Za-z]/g;

/** Cắt chuỗi tối đa `max` ký tự, thêm "…" khi bị cắt */
export const truncate = (text: string, max = MAX_TEXT_LENGTH): string =>
    text.length > max ? `${text.slice(0, max)}…` : text;

/** Dòng đầu (không rỗng) của message lỗi: bỏ mã màu ANSI, bỏ tiền tố "Error: "; không cắt độ dài (specs/test-logging.md mục 5.4 b) */
export const firstLine = (message: string | undefined): string => {
    const line = (message ?? '')
        .replace(ANSI_PATTERN, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0) ?? '';
    return line.replace(/^Error:\s*/, '');
};

/** Tên bước trong bảng suy ra từ tiêu đề test.step: '4. Confirm price' → 'confirm price' */
export const stepNameOf = (title: string): string =>
    title.replace(/^\s*\d+\.\s*/, '').trim().toLowerCase();

/** Số bước trong tiêu đề test.step: '4. Confirm price' → 4; không đánh số → undefined */
export const stepNoOf = (title: string): number | undefined => {
    const m = /^\s*(\d+)\./.exec(title);
    return m ? Number(m[1]) : undefined;
};

/**
 * Số in ở cột đầu bảng và dòng FAILED: `<stepNo>.<subNo>` nếu là bước con, `<stepNo>` nếu không,
 * không có số bước (lần gọi ngoài recorder.step) thì `fallback` (thứ tự lần gọi)
 */
const noOf = (pos: StepPosition, fallback: number): string =>
    pos.stepNo !== undefined && pos.subNo !== undefined ? `${pos.stepNo}.${pos.subNo}` : String(pos.stepNo ?? fallback);

/** Hậu tố lượt: lượt 1 (hoặc flow không retry) không in gì */
export const attemptSuffix = (attempt: number | undefined): string =>
    attempt !== undefined && attempt > 1 ? ` [attempt ${attempt}]` : '';

/** Tên bước kèm nhãn bước con và lượt: 'seat offers D', 'search [attempt 2]' */
const nameOf = (pos: StepPosition): string =>
    `${pos.label ? `${pos.step} ${pos.label}` : pos.step}${attemptSuffix(pos.attempt)}`;

/** Nhãn dòng FAILED: '2.2 seat offers R' */
const failedLabel = (pos: StepPosition, fallback: number): string => `${noOf(pos, fallback)} ${nameOf(pos)}`;

/** JSON một dòng; undefined/null → 'null' */
const toJson = (value: unknown): string => {
    if (value === undefined || value === null) return 'null';
    try {
        return JSON.stringify(value) ?? 'null';
    } catch {
        return String(value);
    }
};

/** Định dạng kỳ vọng lỗi: '400 VALIDATE_ERROR [INFANT_EXCEEDS_ADULT]'. Dùng chung cho dòng expect và passSummary của adapter */
export const formatExpected = (expected: ExpectedError): string => {
    const parts: string[] = [String(expected.status)];
    if (expected.code) parts.push(expected.code);
    if (expected.data && expected.data.length > 0) parts.push(`[${expected.data.join(', ')}]`);
    return parts.join(' ');
};

/** Thụt của dòng lỗi dưới hàng lần gọi: sâu hơn hàng 2 ký tự */
const SUB_INDENT = `${INDENT}  `;
/** Số dòng lỗi kiểm tra tối đa dưới một hàng (Q30) */
const MAX_FAILURES_PER_ROW = 10;
/** Message của validateEnvelopeSuccess: bỏ khi lần gọi đã có dòng error / reason (Q28) */
const ENVELOPE_MESSAGE = /\] (status must be \d+|result must be "Succeeded"|error must be null)$/;

const detail = (label: string, value: string, indent = INDENT): string => `${indent}${label.padEnd(LABEL_WIDTH)}${value}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Chi tiết error.code / error.data của một lần gọi (mục 5.4 a), thụt dưới hàng */
const errorDetailLines = (call: CallRecord): string[] => {
    const sub = (label: string, value: string): string => detail(label, value, SUB_INDENT);
    if (call.http === 'ERR') {
        if (call.networkMessage !== undefined) return [sub('error', `network: ${firstLine(call.networkMessage)}`)];
        if (call.thrownMessage !== undefined) return [sub('error', firstLine(call.thrownMessage))];
        return [];
    }

    const lines: string[] = [];
    if (call.errorCode) lines.push(sub('error', call.errorCode));

    const data = call.errorData;
    if (data === undefined || data === null) return lines;

    if (Array.isArray(data) && data.every((d) => typeof d === 'string')) {
        lines.push(sub('data', truncate(`[${data.join(', ')}]`)));
    } else if (isRecord(data) && Array.isArray(data.reasons)) {
        for (const reason of data.reasons) {
            const code = isRecord(reason) && reason.code != null ? String(reason.code) : '-';
            const description = isRecord(reason) && reason.description != null ? String(reason.description) : '-';
            lines.push(sub('reason', `${code}: ${description}`));
        }
    } else {
        lines.push(sub('data', truncate(toJson(data))));
    }
    return lines;
};

/** Dòng `in` / `out` dưới hàng (mục 5.8): chỉ dòng đầu mỗi nhóm có nhãn */
const noteLines = (call: CallRecord): string[] =>
    ([['in', call.input], ['out', call.output]] as const).flatMap(([label, lines]) =>
        (lines ?? []).map((l, i) => detail(i === 0 ? label : '', truncate(l), SUB_INDENT)),
    );

/** Lần gọi có lỗi response: sai status, không nhận được response, hoặc có error.code */
const hasResponseError = (call: CallRecord): boolean =>
    call.http === 'ERR' || call.http !== call.expectedHttp || !!call.errorCode;

/**
 * Dòng lỗi kiểm tra dưới hàng (mục 5.4 b): dòng đầu message, không nhãn, bỏ dấu ':' cuối
 * (lỗi schema chỉ còn 'Schema validation failed', Q32), tối đa MAX_FAILURES_PER_ROW dòng
 */
const failureLines = (failures: string[], dropEnvelope: boolean): string[] => {
    const messages = failures
        .map((m) => firstLine(m).replace(/:\s*$/, ''))
        .filter((m) => m.length > 0 && !(dropEnvelope && ENVELOPE_MESSAGE.test(m)));
    const lines = messages.slice(0, MAX_FAILURES_PER_ROW).map((m) => `${SUB_INDENT}${m}`);
    if (messages.length > MAX_FAILURES_PER_ROW) {
        lines.push(`${SUB_INDENT}... +${messages.length - MAX_FAILURES_PER_ROW} more`);
    }
    return lines;
};

const expectLine = (expected: ExpectedError, indent = INDENT): string => detail('expect', formatExpected(expected), indent);

const actualLine = (call: CallRecord, indent = INDENT): string =>
    detail('actual', `${call.http} code=${call.errorCode ?? 'null'} data=${truncate(toJson(call.errorData))}`, indent);

/** Mọi dòng lỗi dưới hàng của một lần gọi, theo thứ tự a → b → c (mục 5.4) */
const callDetailLines = (call: CallRecord, outcome: TestOutcome): string[] => {
    const isExpectedCall = outcome.expected !== undefined && call.order === outcome.expectedOrder;
    // Lần gọi khai báo kỳ vọng lỗi: dòng actual đã có error.code / error.data
    const response = !isExpectedCall && hasResponseError(call) ? errorDetailLines(call) : [];
    const lines = [...response, ...failureLines(call.failures ?? [], response.length > 0)];
    if (isExpectedCall && outcome.expected) {
        lines.push(expectLine(outcome.expected, SUB_INDENT), actualLine(call, SUB_INDENT));
    }
    return lines;
};

/** Dòng đầu: bỏ phần rỗng (không có adapter thì không có name / passSummary) */
const headerLine = (mark: string, id: string, name: string, result: string): string => {
    const rest = [name, result].filter((s) => s.length > 0);
    if (rest.length === 0) return `${mark} ${id}`;
    return `${mark} ${id.padEnd(ID_WIDTH)} | ${rest.join(' | ')}`;
};

/** Thứ tự hàng không có lần gọi (SKIP / NOT CALLED) cùng vị trí: theo lượt, số bước, số bước con */
const positionKey = (p: StepPosition): number[] => [p.attempt ?? 1, p.stepNo ?? Number.MAX_SAFE_INTEGER, p.subNo ?? 0];
const comparePosition = (a: StepPosition, b: StepPosition): number => {
    const [ka, kb] = [positionKey(a), positionKey(b)];
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
};

/**
 * Bảng lần gọi, xen hàng `SKIP` (bước không gọi API) và `NOT CALLED` (bước fail trước khi gọi API)
 * vào đúng vị trí (trước lần gọi thứ callsBefore + 1). Dưới mỗi hàng là dòng in / out (mục 5.8)
 * rồi dòng lỗi của hàng đó (mục 5.2, 5.4).
 * Trả về số dòng lỗi đã in để formatTestLog biết có cần dòng error dự phòng không.
 */
const tableLines = (calls: CallRecord[], outcome: TestOutcome): { lines: string[]; detailCount: number } => {
    type Row = { no: string; name: string; http: string; traceId: string; notes: string[]; details: string[] };
    type Extra = StepPosition & { callsBefore: number; failures?: string[] };
    const extras: Extra[] = [...(outcome.skippedSteps ?? []), ...(outcome.notCalledSteps ?? [])];
    const extraText = (s: Extra): string => {
        if (s.checkResult) return s.checkResult.id || 'EMPTY';
        if (s.checkOnly) return 'CHECK ONLY';
        return s.failures ? 'NOT CALLED' : 'SKIP';
    };
    const extraRow = (s: Extra): Row => ({
        no: noOf(s, s.callsBefore + 1),
        name: nameOf(s),
        http: String(s.checkResult?.http ?? '-'),
        traceId: extraText(s),
        notes: [],
        details: s.failures ? failureLines(s.failures, false) : [],
    });
    const extrasBefore = (callsBefore: number): Row[] =>
        extras.filter((s) => s.callsBefore === callsBefore).sort(comparePosition).map(extraRow);

    const rows: Row[] = [
        ...calls.flatMap((c, i) => [
            ...extrasBefore(i),
            {
                no: noOf(c, c.order),
                name: nameOf(c),
                http: String(c.http),
                traceId: `${c.http === 'ERR' || !c.traceId ? 'EMPTY' : c.traceId}${c.retried ? '  RETRIED' : ''}`,
                notes: [...noteLines(c), ...failureLines(c.warnings ?? [], false)],
                details: callDetailLines(c, outcome),
            },
        ]),
        ...extrasBefore(calls.length),
    ];

    const stepWidth = Math.max(MIN_STEP_WIDTH, ...rows.map((r) => r.name.length + 2));
    const noWidth = Math.max(1, ...rows.map((r) => r.no.length));
    return {
        lines: rows.flatMap((r) => [
            `${INDENT}${r.no.padEnd(noWidth)} ${r.name.padEnd(stepWidth)}${r.http.padEnd(3)}  ${r.traceId}`,
            ...r.notes,
            ...r.details,
        ]),
        detailCount: rows.reduce((n, r) => n + r.details.length, 0),
    };
};

/* ------------------------------------------------------------------ */
/* formatTestLog                                                       */
/* ------------------------------------------------------------------ */

/**
 * Dựng log của một test: pass 1 dòng (thêm hàng của bước có cảnh báo, mục 5.9), fail 1 khối (mục 5).
 * Không có adapter: id = outcome.id, name và passSummary rỗng (Q12).
 */
export function formatTestLog(calls: CallRecord[], outcome: TestOutcome, adapterOutput?: AdapterOutput): string {
    const id = adapterOutput?.id || outcome.id;
    const name = adapterOutput?.name ?? '';

    if (outcome.skipReason !== undefined) {
        return headerLine('⊘', id, name, ['SKIPPED', outcome.skipReason].filter(Boolean).join(' '));
    }
    if (outcome.passed) {
        // Bước có cảnh báo in hàng lần gọi như khối fail; các bước khác không in
        const warned = calls.filter((c) => c.warnings?.length);
        const rows = warned.length > 0 ? tableLines(warned, { id, passed: true }).lines : [];
        return [headerLine('✔', id, name, adapterOutput?.passSummary ?? ''), ...rows].join('\n');
    }

    // Quy tắc 5.3: dòng FAILED chỉ cho biết bước fail đầu tiên; chi tiết lỗi in dưới từng hàng
    let failedLabelText: string;
    // Lần gọi đã retry không phải lỗi chính của test
    const firstWrongStatus = calls.find((c) => c.http !== c.expectedHttp && !c.retried);

    if (firstWrongStatus) {
        // #1: lần gọi đầu tiên sai status (kể cả ERR)
        failedLabelText = failedLabel(firstWrongStatus, firstWrongStatus.order);
    } else if (outcome.failedStep) {
        // Chỉ lấy lần gọi thuộc bước (con) fail, không lấy lần gọi của các bước chạy sau (lỗi soft không dừng flow)
        const { callsBefore, callsAfter } = outcome.failedStep;
        const stepCalls = calls.slice(callsBefore, callsAfter);
        const lastCall = stepCalls[stepCalls.length - 1];
        failedLabelText = lastCall
            ? failedLabel(outcome.failedStep, lastCall.order) // #2: bước đã gọi API
            : failedLabel(outcome.failedStep, callsBefore + 1); // #3: bước chưa kịp gọi API (hàng NOT CALLED)
    } else if (calls.length > 0) {
        // Không biết bước fail: lấy lần gọi cuối
        const lastCall = calls[calls.length - 1];
        failedLabelText = failedLabel(lastCall, lastCall.order);
    } else {
        // #4: fail trước lần gọi đầu, ngoài mọi bước
        failedLabelText = 'setup';
    }

    const table = tableLines(calls, outcome);
    const lines: string[] = [headerLine('✘', id, name, `FAILED ${failedLabelText}`), ...table.lines];

    // Lỗi không thuộc bước nào (setup, ngoài recorder.step)
    const loose = (outcome.looseErrors ?? []).map((m) => firstLine(m)).filter((m) => m.length > 0);
    lines.push(...loose.map((m) => detail('error', m)));

    // Dự phòng: khối không có dòng lỗi nào thì in dòng đầu lỗi đầu tiên của test
    if (table.detailCount === 0 && loose.length === 0) {
        const message = firstLine(outcome.errorMessage);
        if (message) lines.push(detail('error', message));
    }

    // Kỳ vọng lỗi mà không tìm thấy lần gọi đã khai báo: in sau bảng
    if (outcome.expected && !calls.some((c) => c.order === outcome.expectedOrder)) {
        lines.push(expectLine(outcome.expected));
    }

    lines.push(...(adapterOutput?.failLines ?? []).map((l) => `${INDENT}${l}`));
    return lines.join('\n');
}
