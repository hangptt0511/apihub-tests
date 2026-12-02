import fs from 'fs';
import path from 'path';
import { UserRole, Session } from './types';
import { LoginResponse } from "../models/auth.model";
import { getCredentials } from '../core/credentials';
import { logger } from "../utils/logger";
// import type: chỉ lấy kiểu, không tạo import vòng với ApiClient lúc chạy
import type { AuthenticationService } from '../services/auth.service';

type AuthService = Pick<AuthenticationService, 'login' | 'refreshToken'>;

/**
 * Quản lý session (access/refresh token) theo từng role cho API test
 */
export class SessionManager {

    private static readonly sessionDir = path.resolve(process.cwd(), 'playwright/.auth');

    /** Coi token như hết hạn sớm 60 giây để tránh gọi sát giờ */
    private static readonly SAFETY_MS = 60_000;

    /** Cache session trong bộ nhớ theo role, tránh đọc + parse file JSON */
    private static readonly cache = new Map<UserRole, Session>();

    /** Gộp các lần gọi đồng thời cùng role thành một lần refresh/login */
    private static readonly pending = new Map<UserRole, Promise<Session>>();

    /**
     * Lấy session còn hạn theo role:
     * - Access token còn hạn -> dùng luôn
     * - Access hết hạn, refresh còn hạn -> refresh
     * - Hết cả hai (hoặc refresh lỗi) -> login lại
     */
    static async get(role: UserRole, auth: AuthService): Promise<Session> {
        const inFlight = this.pending.get(role);
        if (inFlight) {
            return inFlight;
        }

        const task = this.resolve(role, auth).finally(() => this.pending.delete(role));
        this.pending.set(role, task);
        return task;
    }

    /**
     * Lưu token từ response login/refresh theo role
     */
    static save(role: UserRole, tokenResponse: LoginResponse): Session {
        const now = Date.now();

        const session: Session = {
            accessToken: tokenResponse.access_token,
            refreshToken: tokenResponse.refresh_token,
            accessExpiresAt: now + tokenResponse.expires_in * 1000,
            refreshExpiresAt: now + tokenResponse.refresh_expires_in * 1000,
            tokenType: tokenResponse.token_type,
        };

        fs.mkdirSync(this.sessionDir, { recursive: true });
        const sessionPath = this.getSessionPath(role);
        fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2));

        this.cache.set(role, session);

        logger.success('Đã lưu session thành công', { role, path: sessionPath });
        return session;
    }

    /**
     * Xoá cache thủ công - dùng khi cần ép SessionManager đọc lại session mới nhất từ file
     */
    static clearCache(role?: UserRole): void {
        if (role) {
            this.cache.delete(role);
        } else {
            this.cache.clear();
        }
    }

    private static async resolve(role: UserRole, auth: AuthService): Promise<Session> {
        let session = this.cache.get(role) ?? this.readFromFile(role);

        if (session && this.isExpired(session.accessExpiresAt)) {
            // Cache có thể cũ: worker khác đã refresh và ghi file mới, nên đọc lại file cho chắc
            this.cache.delete(role);
            session = this.readFromFile(role);
        }

        if (session && !this.isExpired(session.accessExpiresAt)) {
            this.cache.set(role, session);
            return session;
        }
        
        let loginRequest = getCredentials(role);
        if (session && !this.isExpired(session.refreshExpiresAt)) {
            logger.debug('Access token hết hạn, đang refresh', { role });
            try {
                let refreshTokenRequest = {
                    refreshToken: session.refreshToken,
                    clientId: loginRequest.clientId,
                    clientSecret: loginRequest.clientSecret,
                };
                const res = await auth.refreshToken(refreshTokenRequest);
                if (res.data) {
                    return this.save(role, res.data);
                }
            } catch (error) {
                logger.warn('Refresh token thất bại', { role, error: String(error) });
            }
            logger.warn('Refresh không thành công, đăng nhập lại', { role });
        }

        logger.debug('Đang đăng nhập', { role });
        const res = await auth.login(loginRequest);
        if (!res.data) {
            throw new Error(`[SessionManager] Login thất bại cho role "${role}"`);
        }
        return this.save(role, res.data);
    }

    /** Đọc session từ file, trả về null nếu chưa có file */
    private static readFromFile(role: UserRole): Session | null {
        const sessionPath = this.getSessionPath(role);

        if (!fs.existsSync(sessionPath)) {
            return null;
        }

        let session: Session;
        try {
            session = JSON.parse(fs.readFileSync(sessionPath, 'utf-8')) as Session;
        } catch (error) {
            throw new Error(
                `[SessionManager] Không đọc/parse được file session.\nFile: ${sessionPath}\nLỗi: ${error}`
            );
        }

        if (!session.accessToken) {
            throw new Error(`[SessionManager] Không tìm thấy accessToken cho role "${role}"`);
        }

        logger.debug('Đã tải session từ file', { role });
        return session;
    }

    private static isExpired(expiresAt: number): boolean {
        return Date.now() >= expiresAt - this.SAFETY_MS;
    }

    private static getSessionPath(role: UserRole): string {
        return path.join(this.sessionDir, `${role}-session.json`);
    }
}