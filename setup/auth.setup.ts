import { test as setup, request } from '@playwright/test';
import { AuthenticationService } from "../services/auth.service";
import { ApiClient } from "../core/api-client";
import { SessionManager } from "../core/session-manager";
import { AuthValidator } from "../validators/auth.validator";
import { getCredentials } from "../core/credentials";

setup('authenticate via API', async () => {
  const requestContext = await request.newContext({
    baseURL: process.env.BASE_URL,
  });

  try {
    // ApiClient không gán role -> không gắn Bearer token khi login
    const apiClient = new ApiClient(requestContext);
    const authenticationService = new AuthenticationService(apiClient);

    const loginResponse = await authenticationService.login(getCredentials('admin'));
    AuthValidator.validateLoginResponse(loginResponse);

    // Lưu lại admin session (save giờ là hàm đồng bộ)
    SessionManager.save('admin', loginResponse.data);
  } finally {
    // Đóng API context kể cả khi login hoặc validate bị lỗi
    await requestContext.dispose();
  }
});