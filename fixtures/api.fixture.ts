import { test as base, request } from "@playwright/test";
import { ApiClient } from "../core/api-client";
import { logger } from "../utils/logger";
import { CleanupAction } from "../utils/cleanup.util";
import { Deletable, Register, Revokeable } from "../core/types";
import { FlightSearchValidator } from "../validators/flight-search.validator";
import { FlightService } from "../services/flight.service";
import { FlightContext } from "../core/flight-context";
import { SeatOfferValidator } from "../validators/seat-offer.validator";
import { AncillaryOfferValidator } from "../validators/ancillary-offer.validator";
import { ConfirmPriceValidator } from "../validators/confirm-price.validator";
import { BookingCreateValidator } from "../validators/booking-create.validator";
import { BookingService } from "../services/booking.service";
import { ApiRecorder } from '../core/api-recorder';

const CLEANUP_NOTE = 'Auto cleanup';
/** Mỗi feature API gom service + validator vào một fixture, giống fixture UI ({ page, validator }) */
type ApiFeature<S, V> = { service: S; validator: V };

export type ApiFixtures = {
    adminApiClient: ApiClient;
    registerCreatedId: Register;
    flightApi: ApiFeature<FlightService, FlightSearchValidator>;
    flightContext: FlightContext;
    seatApi: ApiFeature<FlightService, SeatOfferValidator>;
    ancillaryApi: ApiFeature<FlightService, AncillaryOfferValidator>;
    confirmApi: ApiFeature<FlightService, ConfirmPriceValidator>;
    bookingApi: ApiFeature<BookingService, BookingCreateValidator>;
    recorder: ApiRecorder;
};

export const test = base.extend<ApiFixtures>({
    adminApiClient: async ({ }, use) => {
        const requestContext = await request.newContext({ baseURL: process.env.BASE_URL });
        const apiClient = new ApiClient(requestContext, 'admin');
        await use(apiClient);
        await requestContext.dispose();
    },

    /**
  * Cho phép test case đăng ký id vừa tạo kèm service tương ứng để tự động dọn dẹp
  * Dọn tuần tự theo thứ tự ngược với thứ tự đăng ký (con trước, cha sau); lệnh lỗi không chặn
  * các lệnh còn lại và được log lại để tránh rác dữ liệu âm thầm tồn đọng.
  */
    registerCreatedId: async ({ }, use) => {
        const createdItems: Array<{
            id: string;
            action: CleanupAction;
            run: () => Promise<unknown>;
        }> = [];

        const register: Register = (
            id: string | undefined,
            service: Deletable | Revokeable,
            action: CleanupAction = 'delete',
        ) => {
            if (!id) return;
            createdItems.push({
                id,
                action,
                run: () =>
                    action === 'revoke'
                        ? (service as Revokeable).revoke({ id, note: CLEANUP_NOTE })
                        : (service as Deletable).delete(id),
            });
        };

        await use(register);

        if (createdItems.length === 0) return;

        // LIFO: bản ghi sinh sau (con) dọn trước, sinh trước (cha) dọn sau.
        // Tuần tự vì các bản ghi phụ thuộc nhau; một lệnh lỗi không chặn các lệnh còn lại.
        const failedItems: Array<{ id: string; action: CleanupAction }> = [];
        for (const { id, action, run } of [...createdItems].reverse()) {
            try {
                await run();
            } catch (error) {
                failedItems.push({ id, action });
                logger.warn(`Cleanup (${action}) bản ghi thất bại`, { id, action, error: String(error) });
            }
        }
        if (failedItems.length > 0) {
            logger.warn('Cleanup thất bại - còn bản ghi chưa dọn được', { failedItems });
        }
    },

    flightApi: async ({ adminApiClient }, use) => {
        const service = new FlightService(adminApiClient);
        await use({ service, validator: new FlightSearchValidator() });
    },

    flightContext: async ({ }, use) => {
        await use(new FlightContext());
    },

    seatApi: async ({ adminApiClient }, use) => {
        const service = new FlightService(adminApiClient);
        await use({ service, validator: new SeatOfferValidator() });
    },

    ancillaryApi: async ({ adminApiClient }, use) => {
        const service = new FlightService(adminApiClient);
        await use({ service, validator: new AncillaryOfferValidator() });
    },

    confirmApi: async ({ adminApiClient }, use) => {
        const service = new FlightService(adminApiClient);
        await use({ service, validator: new ConfirmPriceValidator() });
    },

    bookingApi: async ({ adminApiClient }, use) => {
        const service = new BookingService(adminApiClient);
        await use({ service, validator: new BookingCreateValidator() });
    },

    recorder: async ({ }, use, testInfo) => {
        const recorder = new ApiRecorder(testInfo);
        await use(recorder);
        if (testInfo.status !== testInfo.expectedStatus) {
            testInfo.annotations.push({ type: 'traceIds', description: recorder.logTraceIds() });
        }
    },
});

export { expect } from "@playwright/test";