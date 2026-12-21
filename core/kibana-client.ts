import type { APIRequestContext, APIResponse } from '@playwright/test';
import type { KibanaConfig } from './credentials';

/**
 * Client gọi HTTP API của Kibana bằng Basic auth (user / pass trong .env).
 * Tách khỏi ApiClient vì response của Kibana không có envelope { traceId, status, result, error, data }.
 * Lỗi (network, 401, 5xx) throw Error có prefix [KibanaClient], không kèm user / pass.
 */
export class KibanaClient {
    private readonly headers: Record<string, string>;

    constructor(
        private readonly request: APIRequestContext,
        private readonly config: KibanaConfig,
    ) {
        const token = Buffer.from(`${config.username}:${config.password}`).toString('base64');
        // Kibana bắt buộc có kbn-xsrf với mọi request không phải GET
        this.headers = { Authorization: `Basic ${token}`, 'kbn-xsrf': 'apihub-tests' };
    }

    async post<T>(path: string, data: unknown): Promise<T> {
        let res: APIResponse;
        try {
            // Không theo redirect: chưa đăng nhập được thì Kibana chuyển về trang login (HTML)
            res = await this.request.post(`${this.config.url}${path}`, {
                data,
                headers: this.headers,
                maxRedirects: 0,
                timeout: 15_000,
            });
        } catch (e) {
            // Chỉ giữ dòng đầu: các dòng sau của Playwright (Call log) có cả header Authorization
            throw new Error(`[KibanaClient] POST ${path}: ${String((e as Error).message).split('\n')[0]}`);
        }
        if (!res.ok()) {
            throw new Error(`[KibanaClient] POST ${path} returned HTTP ${res.status()}`);
        }
        return (await res.json()) as T;
    }
}
