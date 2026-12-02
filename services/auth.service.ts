import { ApiClient } from "../core/api-client";
import { ENDPOINTS } from "../core/endpoints"
import * as MODELS from "../models/auth.model"
import { ApiResponse } from "../core/types";

export class AuthenticationService {
    constructor(
        private readonly apiClient: ApiClient
    ) { }

    async login(request: MODELS.LoginRequest): Promise<ApiResponse<MODELS.LoginResponse>> {
        return this.apiClient.post<MODELS.LoginRequest, MODELS.LoginResponse>({
            url: ENDPOINTS.AUTH.LOGIN,
            data: request,
        });
    }
    async refreshToken(request: MODELS.RefreshTokenRequest): Promise<ApiResponse<MODELS.LoginResponse>> {
        return this.apiClient.post<MODELS.RefreshTokenRequest, MODELS.LoginResponse>({
            url: ENDPOINTS.AUTH.REFRESH_TOKEN,
            data: request,
        });
    }
}