import { ApiErrorOptions } from "./types";

/**
 * Đại diện cho 1 lỗi xảy ra khi gọi API
 * Bao gồm cả 2 trường hợp:
 *  - Lỗi network/connection (server không phản hồi, timeout, DNS fail...)
 *  - Lỗi HTTP status trả về từ server (400, 401, 500...)
 *
 * Mục đích: giữ nguyên type information (method, url, status, request, response)
 * khi lỗi được throw và catch ở nơi khác (Service, Fixture, Validator),
 * thay vì chỉ throw 1 Error thường và mất hết context.
 */
export class ApiError extends Error {

    public readonly method: string;
    public readonly url: string;

    /**
     * status = 0 là quy ước cho lỗi network/connection (không nhận được HTTP response)
     * status > 0 là mã lỗi HTTP thực tế trả về từ server
     */
    public readonly status: number;

    public readonly request?: unknown;
    public readonly response?: unknown;

    constructor(options: ApiErrorOptions) {

        super(
            options.message ??
            `${options.method} ${options.url} failed with status ${options.status}`
        );

        this.name = "ApiError";

        this.method = options.method;
        this.url = options.url;
        this.status = options.status;
        this.request = options.request;
        this.response = options.response;

        // Cần thiết khi extends built-in class (Error) và compile target ES5/ES6
        // để instanceof ApiError hoạt động đúng
        Object.setPrototypeOf(this, ApiError.prototype);
    }
}