import { UserRole } from './types';
import { LoginRequest } from '../models/auth.model';

export function getCredentials(role: UserRole): LoginRequest {
    const prefix = role.toUpperCase();
    const username = process.env[`${prefix}_USERNAME`];
    const password = process.env[`${prefix}_PASSWORD`];
    const clientId = process.env[`${prefix}_CLIENT_ID`];
    const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];

    if (!username || !password || !clientId || !clientSecret) {
        throw new Error(`[Credentials] Missing one of the environment variables for role "${role}"`);
    }
    return { username, password, clientId, clientSecret };
}

/** Thông tin kết nối Kibana. url gồm cả space, ví dụ https://host/s/staging-space */
export interface KibanaConfig {
    url: string;
    username: string;
    password: string;
    /** Index chứa log của API hub, phải cùng môi trường với BASE_URL */
    index: string;
}

/** Kibana là tuỳ chọn: thiếu biến thì trả null (không throw) để nơi gọi bỏ qua bước kiểm tra log */
export function getKibanaConfig(): KibanaConfig | null {
    const url = process.env.KIBANA_URL?.replace(/\/+$/, '');
    const username = process.env.KIBANA_USERNAME;
    const password = process.env.KIBANA_PASSWORD;
    const index = process.env.KIBANA_INDEX || 'evc-flight-hub-staging-logs-*';
    return url && username && password ? { url, username, password, index } : null;
}
