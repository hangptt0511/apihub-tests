export interface LoginRequest {
    username: string;
    password: string;
    clientId: string;
    clientSecret: string;
}

export interface LoginResponse {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    scope: string;
    token_type: string;
    refresh_expires_in:number;
}

export interface RefreshTokenRequest {
    refreshToken:string;
    clientId: string;
    clientSecret: string;
}
