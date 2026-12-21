/** status của log một lần gọi API */
export const LOG_FAILURE_STATUS = 'FAILURE';
/** log_type của request tới API hub; ghi sau khi xử lý xong, nên có log này là các lần gọi hãng đã ghi trước đó */
export const BACKEND_LOG_TYPE = 'request_backend';

/** Các field của log được lấy về. Không lấy request_body / response_body (có thông tin khách, token), trừ body webhook kế toán */
export const LOG_FIELDS = [
    '@timestamp', 'traceId', 'status', 'log_type', 'event', 'endpoint', 'request_size_bytes',
] as const;

/** Một dòng log của API hub. request_size_bytes Elasticsearch trả về dạng số */
export type ApiLog = Partial<Record<Exclude<(typeof LOG_FIELDS)[number], 'request_size_bytes'>, string>> & {
    request_size_bytes?: number | string;
};

/** Response của internal/search/es: rawResponse là response gốc của Elasticsearch */
export interface KibanaSearchResponse<T> {
    rawResponse: { hits: { hits: { _source: T }[] } };
}
