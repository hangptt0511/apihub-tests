import { test as base, request } from "@playwright/test";
import { ApiClient } from "../core/api-client";
import { logger } from "../utils/logger";
import { CreatedBookingRef, RegisterCreatedId } from "../core/types";
import { FlightSearchValidator } from "../validators/flight-search.validator";
import { FlightService } from "../services/flight.service";
import { FlightContext } from "../core/flight-context";
import { SeatOfferValidator } from "../validators/seat-offer.validator";
import { AncillaryOfferValidator } from "../validators/ancillary-offer.validator";
import { ConfirmPriceValidator } from "../validators/confirm-price.validator";
import { BookingCreateValidator } from "../validators/booking-create.validator";
import { BookingService } from "../services/booking.service";
import { ManagerBookingService } from "../services/manager-booking.service";
import { BookingCancelValidator } from "../validators/booking-cancel.validator";
import { BookingRetrieveValidator } from "../validators/booking-retrieve.validator";
import { TicketIssueValidator } from "../validators/ticket-issue.validator";
import { ApiRecorder } from '../core/api-recorder';

/** Mỗi feature API gom service + validator vào một fixture, giống fixture UI ({ page, validator }) */
type ApiFeature<S, V> = { service: S; validator: V };

export type ApiFixtures = {
    adminApiClient: ApiClient;
    registerCreatedId: RegisterCreatedId;
    flightApi: ApiFeature<FlightService, FlightSearchValidator>;
    flightContext: FlightContext;
    seatApi: ApiFeature<FlightService, SeatOfferValidator>;
    ancillaryApi: ApiFeature<FlightService, AncillaryOfferValidator>;
    confirmApi: ApiFeature<FlightService, ConfirmPriceValidator>;
    bookingApi: ApiFeature<BookingService, BookingCreateValidator>;
    cancelApi: ApiFeature<ManagerBookingService, BookingCancelValidator>;
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    issueApi: ApiFeature<BookingService, TicketIssueValidator>;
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
     * Đăng ký PNR vừa tạo; teardown gọi API huỷ cho từng PNR (cancelApi.service.cancel).
     * Huỷ tuần tự, PNR tạo sau huỷ trước. Lệnh lỗi (throw hoặc result khác "Succeeded")
     * chỉ log warn [CLEANUP] kèm PNR + traceId, không chặn PNR còn lại, không làm test fail.
     * Phụ thuộc cancelApi (và qua đó adminApiClient) nên client chỉ dispose sau khi huỷ xong.
     * PNR đã huỷ trong test (cancel flow ghi vào flightContext) thì bỏ qua.
     */
    registerCreatedId: async ({ cancelApi, flightContext }, use) => {
        const created = new Map<string, CreatedBookingRef>();

        await use(({ pnrNumber, airline }) => {
            const pnr = pnrNumber?.trim();
            if (pnr && !created.has(pnr)) created.set(pnr, { pnrNumber: pnr, airline });
        });

        const failed: string[] = [];
        for (const booking of [...created.values()].reverse()) {
            if (flightContext.isCancelled(booking.pnrNumber)) continue;
            try {
                // ApiClient không throw khi 4xx/5xx, nên phải kiểm result
                const res = await cancelApi.service.cancel(booking);
                if (res.result !== 'Succeeded') {
                    failed.push(booking.pnrNumber);
                    logger.warn('[CLEANUP] Cancel booking failed', {
                        ...booking,
                        status: res.status,
                        traceId: res.traceId,
                        code: res.error?.code,
                    });
                }
            } catch (error) {
                failed.push(booking.pnrNumber);
                logger.warn('[CLEANUP] Cancel booking failed', { ...booking, error: String(error) });
            }
        }
        if (failed.length > 0) {
            logger.warn('[CLEANUP] Some bookings were not cancelled, cancel them manually', { pnrNumbers: failed });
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

    cancelApi: async ({ adminApiClient }, use) => {
        const service = new ManagerBookingService(adminApiClient);
        await use({ service, validator: new BookingCancelValidator() });
    },

    retrieveApi: async ({ adminApiClient }, use) => {
        const service = new BookingService(adminApiClient);
        await use({ service, validator: new BookingRetrieveValidator() });
    },

    issueApi: async ({ adminApiClient }, use) => {
        const service = new BookingService(adminApiClient);
        await use({ service, validator: new TicketIssueValidator() });
    },

    /** Ghi lần gọi API của test; teardown in đúng một console.log: pass 1 dòng, fail 1 khối */
    recorder: async ({ }, use, testInfo) => {
        const recorder = new ApiRecorder();
        await use(recorder);
        let output: string;
        try {
            output = recorder.flush(testInfo);
        } catch (e) {
            // Dựng log lỗi không được làm teardown fail (test pass thành fail)
            output = `⚠ ${testInfo.title} | ${testInfo.status} | log build error: ${e instanceof Error ? e.message : String(e)}`;
        }
        console.log(output);
    },
});

export { expect } from "@playwright/test";