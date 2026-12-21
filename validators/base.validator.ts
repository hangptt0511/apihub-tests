import { expect } from '@playwright/test';
import type { ZodTypeAny } from 'zod';
import { ApiResponse, ExpectedResponse } from '../core/types';
import { formatZodIssues } from '../utils/zod-helper';

/**
 * Validator dùng chung cho mọi API có envelope { status, result, error, data }.
 * TData là kiểu của `data` khi thành công (ví dụ FlightOffer[]).
 * Lớp con khai báo `name` và `schema`; override `assertUsable` nếu response cần thêm điều kiện mới dùng được.
 */
export abstract class BaseValidator<TData> {
    protected abstract readonly name: string;
    /** Không ép khớp TData, để model và schema lệch nhau nhỏ không chặn compile */
    protected abstract readonly schema: ZodTypeAny;

    // ---------- Envelope thành công ----------

    /** Status sai thì dừng (expect cứng); result / error sai thì ghi lỗi soft */
    validateEnvelopeSuccess(response: ApiResponse<TData>, expectedStatus = 200): void {
        expect(Number(response.status), `[${this.name}] status must be ${expectedStatus}`).toBe(expectedStatus);
        expect.soft(response.result, `[${this.name}] result must be "Succeeded"`).toBe('Succeeded');
        expect.soft(response.error, `[${this.name}] error must be null`).toBeNull();
    }

    // ---------- Envelope lỗi kỳ vọng ----------

    /**
     * Kiểm response lỗi theo ExpectedResponse: status (cứng), result, error.code, error.data, data === null (soft).
     * Không kiểm error.message và traceId.
     * error.data: kiểm Array.isArray trước, không phải mảng thì ghi một lỗi soft và bỏ qua includes.
     * Thông tin lỗi (status, code, data) không gắn annotation: recorder in dòng expect / actual
     * trong khối log khi test fail (specs/test-logging.md mục 6.3).
     */
    validateExpectedError(
        response: ApiResponse<unknown>,
        expected: ExpectedResponse,
        tag: string,
    ): void {
        const status = Number(response.status);
        const errorData = response.error?.data;
        const isArray = Array.isArray(errorData);
        const expectedCodes = expected.data ?? [];

        const softChecks: { ok: boolean; message: string }[] = [
            {
                ok: response.result === 'Failed',
                message: `${tag}: result must be "Failed", got ${JSON.stringify(response.result)}`,
            },
            ...(expected.code === undefined
                ? []
                : [{
                    ok: response.error?.code === expected.code,
                    message: `${tag}: error.code must be "${expected.code}", got ${JSON.stringify(response.error?.code ?? null)}`,
                }]),
            ...(expectedCodes.length === 0
                ? []
                : isArray
                    ? expectedCodes.map((code) => ({
                        ok: (errorData as unknown[]).includes(code),
                        message: `${tag}: error.data must contain "${code}", got ${JSON.stringify(errorData)}`,
                    }))
                    : [{
                        ok: false,
                        message: `${tag}: error.data must be an array, got ${errorData === null ? 'null' : typeof errorData} ${JSON.stringify(errorData ?? null)}`,
                    }]),
            {
                ok: response.data === null,
                message: `${tag}: data must be null, got ${JSON.stringify(response.data)}`,
            },
        ];

        expect(status, `${tag}: status must be ${expected.status}, got ${status}`).toBe(expected.status);
        for (const check of softChecks) {
            expect.soft(check.ok, check.message).toBe(true);
        }
    }

    // ---------- Schema ----------

    /** Ném lỗi liệt kê toàn bộ field sai, không chỉ field sai đầu tiên */
    validateSchema(response: ApiResponse<TData>): void {
        const result = this.schema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[${this.name}] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /**
     * Schema của riêng các item đã chọn (offer, ghế, dịch vụ) trong response dạng danh sách; item không chọn không kiểm.
     * Ném một lỗi liệt kê mọi field sai của mọi item, mỗi item có `label` (tiếng Anh) đứng trước.
     */
    protected validateItemsSchema(schema: ZodTypeAny, items: { label: string; data: unknown }[]): void {
        const issues = items.flatMap(({ label, data }) => {
            const result = schema.safeParse(data);
            return result.success ? [] : [`${label}:\n${formatZodIssues(result.error, data)}`];
        });
        if (issues.length > 0) {
            throw new Error(`[${this.name}] Schema validation failed:\n${issues.join('\n')}`);
        }
    }

    /** Như validateSchema, và yêu cầu data không null, không phải mảng rỗng, qua được assertUsable */
    validateSchemaNotEmpty(response: ApiResponse<TData>): TData {
        this.validateSchema(response);

        const data = response.data;
        if (data == null || (Array.isArray(data) && data.length === 0)) {
            throw new Error(`[${this.name}] data is empty`);
        }

        this.assertUsable(data);
        return data;
    }

    /**
     * Điều kiện để response dùng được cho bước sau, ngoài schema (model để nhiều field optional).
     * Mặc định không kiểm thêm. Lớp con override và throw Error có prefix `[name]` khi thiếu.
     */
    protected assertUsable(_data: TData): void {}
}
