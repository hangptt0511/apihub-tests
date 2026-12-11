// Kiểu dữ liệu hợp lệ cho từng giá trị Query Param
export type QueryParamValue =
    | string
    | number
    | boolean
    | null
    | undefined
    | Array<string | number | boolean>;

// Chấp nhận cả Record chuẩn lẫn Record<string, unknown> cho Negative Testing
export type ApiQueryParams =
    | Record<string, QueryParamValue>
    | Record<string, unknown>;

export interface ApiRequest<TBody = unknown> {

    url: string;

    data?: TBody;

    params?: ApiQueryParams;

    headers?: Record<string, string>;

    timeout?: number;
    contentType?: "application/x-www-form-urlencoded";

}

//API Response
/** Phần error trong response lỗi */
export interface ApiErrorBody {
    code: string;
    message: string;
    data: unknown | null;
}

/** Response của API: dùng chung cho mọi endpoint */
export interface ApiResponse<TData> {
    traceId: string;
    /** HTTP status code thật (số), không lấy từ body vì body trả dạng chuỗi "403" */
    status: number;
    result: 'Succeeded' | 'Failed';
    error: ApiErrorBody | null;
    data: TData | null;
    /** Thời gian gọi API (ms), tiện cho kiểm tra hiệu năng cơ bản */
    duration: number;
}

/** Body thô server trả về, mọi field đều có thể thiếu nếu server lỗi */
export interface RawApiBody<TData> {
    traceId?: string;
    status?: string;
    result?: 'Succeeded' | 'Failed';
    error?: ApiErrorBody | null;
    data?: TData | null;
}

export type UserRole =
    | "admin";

export interface Session {
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: number;   // timestamp (ms)
    refreshExpiresAt: number;  // timestamp (ms)
    tokenType: string;
}

export interface StorageState {
    cookies: unknown[];

    origins: {
        origin: string;

        localStorage: {
            name: string;
            value: string;
        }[];
    }[];
}

/**
 * Tầng Envelope Response Wrapper chuẩn của Backend API (.NET / Java Enterprise Pattern)
 * Tất cả API Response Body từ Server đều bọc trong cấu trúc này
 */
export interface BaseApiResponseWrapper<T = any> {
    /** 
     * Dữ liệu chính (Payload) của API hoặc thông tin lỗi bóc tách
     * - Nếu 200 OK: Chứa object/array kết quả nghiệp vụ
     * - Nếu 400 Bad Request: Chứa object lỗi validation dạng { "Master.effectiveOn": ["..."] }
     */
    value: T;

    /** Mã HTTP Status Code phản hồi từ tầng BE (VD: 200, 400) */
    status?: number;

    /** Cờ đánh dấu response thành công hay thất bại chuẩn từ API Result Filter */
    isResponseResult?: boolean;

    /** Mã thông báo / Mã lỗi định danh từ Backend (VD: 'MSG_INSERT_SUCCESS', 'MSG_DUPLICATE_RECORD') */
    code?: string;

    /** Thông điệp / Cảnh báo chi tiết trả về từ Backend */
    message?: string;

    /** Danh sách các lỗi validation phân theo trường (nếu backend trả riêng ngoài `value`) */
    errors?: Record<string, string[]>;

    /** Hỗ trợ các trường bổ sung linh hoạt từ Backend */
    [key: string]: unknown;
}
/** Response lỗi kỳ vọng của một API (negative case, Spec B). Không kiểm `message` */
export interface ExpectedResponse {
    status: number;
    code?: string;
    message?: string;
    data?: string[];
}

/** Tham số tạo ApiError (xem core/api-error.ts) */
export interface ApiErrorOptions {
    method: string;
    url: string;
    /** 0 = lỗi network/connection, > 0 = mã HTTP thật */
    status: number;
    request?: unknown;
    response?: unknown;
    message?: string;
}

// Cleanup dữ liệu (fixture registerCreatedId)

/** Booking đã tạo, cần huỷ ở teardown (khớp BookingCancellationRequest) */
export interface CreatedBookingRef {
    pnrNumber: string;
    airline: string;
}

/** Đăng ký PNR vừa tạo để fixture huỷ ở teardown. PNR rỗng / đã đăng ký thì bỏ qua */
export type RegisterCreatedId = (booking: CreatedBookingRef) => void;
