// core/api-recorder.ts
import fs from 'node:fs';
import path from 'node:path';
import type { TestInfo } from '@playwright/test';

/** Key bị che khi lưu. Thêm key khác nếu payload của bạn có */
const SENSITIVE_KEYS = /^(password|clientSecret|client_secret|access_token|refresh_token|token|authorization|secret)$/i;

const mask = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(mask);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEYS.test(k) ? '***' : mask(v)]),
        );
    }
    return value;
};

const slug = (s: string): string =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 100) || 'step';

export interface RecordedStep {
    order: number;
    step: string;
    at: string;            // ISO time
    durationMs?: number;
    request: unknown;
    response?: unknown;
    error?: string;
    traceId?: string;
}

/** Lấy traceId từ response. Chỉnh theo vị trí thật trong ApiResponse của bạn */
const extractTraceId = (response: unknown): string | undefined => {
    const r = response as Record<string, any> | null | undefined;
    const value = r?.traceId;
    return value == null ? undefined : String(value);
};

export class ApiRecorder {
    private readonly steps: RecordedStep[] = [];

    constructor(
        private readonly testInfo: TestInfo,
        private readonly rootDir = 'payload-logs',
    ) { }

    /**
     * Gọi API và lưu lại request + response.
     * Trả về response nguyên bản, nên thay thế trực tiếp cho `await service.xxx(req)`.
     */
    async call<TReq, TRes>(step: string, request: TReq, fn: () => Promise<TRes>): Promise<TRes> {
        const entry: RecordedStep = {
            order: this.steps.length + 1,
            step,
            at: new Date().toISOString(),
            request: mask(request),
        };
        const started = Date.now();

        try {
            const response = await fn();
            entry.response = mask(response);
            entry.traceId = extractTraceId(response);
            return response;
        } catch (e) {
            entry.error = e instanceof Error ? e.message : String(e);
            throw e;
        } finally {
            entry.durationMs = Date.now() - started;
            this.steps.push(entry);
        }
    }

    private async attach(e: RecordedStep): Promise<void> {
        const prefix = `${String(e.order).padStart(2, '0')}-${slug(e.step)}`;
        const json = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2), 'utf-8');

        await this.testInfo.attach(`${prefix}-request.json`, { body: json(e.request), contentType: 'application/json' });
        if (e.response !== undefined) {
            await this.testInfo.attach(`${prefix}-response.json`, { body: json(e.response), contentType: 'application/json' });
        }
        if (e.error) {
            await this.testInfo.attach(`${prefix}-error.txt`, { body: Buffer.from(e.error, 'utf-8'), contentType: 'text/plain' });
        }
    }

    /** Ghi toàn bộ các bước của test ra một file JSON. Gọi ở phần teardown của fixture */
    async flush(): Promise<string | undefined> {
        if (this.steps.length === 0) return undefined;

        const retry = this.testInfo.retry > 0 ? `-retry${this.testInfo.retry}` : '';
        const dir = path.join(this.rootDir, slug(this.testInfo.project.name));
        const file = path.join(dir, `${slug(this.testInfo.titlePath.slice(1).join(' '))}${retry}.json`);

        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
            file,
            JSON.stringify(
                { title: this.testInfo.titlePath.slice(1).join(' > '), status: this.testInfo.status, steps: this.steps },
                null,
                2,
            ),
            'utf-8',
        );
        return file;
    }

    /** Log gọn: chỉ số thứ tự, tên bước và traceId. Trả về chuỗi để gắn vào report */
    logTraceIds(): string {
        const lines = this.steps.map((s) => `#${s.order} ${s.step}: ${s.traceId ?? 'không có traceId'}`);
        const text = lines.join('\n');
        console.log(`[traceId]\n${text}`);
        return text;
    }

    /** Đính kèm payload của mọi bước đã ghi, gọi từ fixture khi test fail */
    async attachAll(): Promise<void> {
        for (const entry of this.steps) {
            await this.attach(entry);
        }
    }
}