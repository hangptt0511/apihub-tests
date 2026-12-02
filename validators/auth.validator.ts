import { LoginResponse } from "../models/auth.model"
import { ApiResponse } from "../core/types";
import { logger } from "../utils/logger";

export class AuthValidator {
    static validateLoginResponse(
        response: ApiResponse<LoginResponse>
    ): asserts response is ApiResponse<LoginResponse> & { data: LoginResponse } {
        if (response.result !== 'Succeeded' || !response.data) {
            throw new Error(
                `[AuthValidator] Login thất bại: ${response.error?.code} - ${response.error?.message} (traceId: ${response.traceId})`
            );
        }
        if (!response.data.access_token || !response.data.refresh_token) {
            throw new Error('[AuthValidator] Response login thiếu access_token hoặc refresh_token');
        }
    }
}