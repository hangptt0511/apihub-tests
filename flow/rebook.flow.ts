import type { BookingService } from '../services/booking.service';
import type { ManagerBookingService } from '../services/manager-booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { RebookPricingValidator } from '../validators/rebook-pricing.validator';
import type { RebookBookingValidator } from '../validators/rebook-booking.validator';
import type * as RB_MODELS from '../models/rebook.model';
import type { Booking } from '../models/flight-order.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse } from '../core/types';
import type { BookingScenario } from '../data/booking.data';
import type { RetrievedBooking } from './retrieve.step';
import { bookingText, createdOutput, rebookInput, rebookPassNote, rebookPricingOutput } from '../utils/step-log.util';

type ApiFeature<S, V> = { service: S; validator: V };

/** Chờ trước khi Retrieve lại sau khi đặt lại báo lỗi: lệnh gửi sang hãng có thể xong sau khi API đã trả lỗi */
const REBOOK_SETTLE_MS = 5_000;

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface RebookFlowApis {
    rebookPricingApi: ApiFeature<ManagerBookingService, RebookPricingValidator>;
    rebookApi: ApiFeature<ManagerBookingService, RebookBookingValidator>;
    /** Retrieve PNR mới sau khi đặt lại, hoặc PNR cũ khi đặt lại báo lỗi để kiểm booking còn giữ nguyên */
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/** Phần scenario quyết định cách đặt lại */
export type RebookScenario = Pick<BookingScenario, 'rebookOptions'>;

/** Kết quả tính giá đặt lại: request đã gửi, data đã validate và pricingKey cho bước đặt lại */
interface PricedRebook {
    booking: RetrievedBooking;
    request: RB_MODELS.PricingRebookRequest;
    data: RB_MODELS.PricingRebookResponse;
    pricingKey: string;
}

/** Kết quả đặt lại: request đã gửi, data đã validate và booking mới */
export interface RebookedBooking {
    booking: RetrievedBooking;
    request: RB_MODELS.RebookRequest;
    data: RB_MODELS.RebookResponse;
    rebooked: Booking & { pnrNumber: string };
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* Mỗi flow chỉ đặt lại 1 PNR.                                         */
/* ------------------------------------------------------------------ */

/** Tính giá đặt lại, nhận flightInfo + pricingKey; chuyến bay phải giống Retrieve bước 6, giá lệch chỉ cảnh báo */
async function pricingStep(
    { rebookPricingApi, recorder }: RebookFlowApis,
    booking: RetrievedBooking,
    isOldPnr: RB_MODELS.IsOldPnr,
): Promise<PricedRebook> {
    const { service, validator } = rebookPricingApi;
    const { pnrNumber, airline } = booking.request;
    // subStep chỉ để gắn PNR vào hàng log ('7 rebook pricing ABC123')
    return recorder.subStep(pnrNumber, 1, async () => {
        const request: RB_MODELS.PricingRebookRequest = { pnrNumber, airline, isOldPnr };
        const res = await recorder.call(() => service.pricingRebook(request), {
            input: () => rebookInput(isOldPnr, booking.data),
        });
        if (res.data) recorder.addOutput(() => rebookPricingOutput(res.data?.flightInfo));

        const data = validator.validateAll(res, pnrNumber);
        recorder.addWarnings(validator.validateMatchesBooking(pnrNumber, booking.data, data));
        return { booking, request, data, pricingKey: validator.selectPricingKey(pnrNumber, data) };
    });
}

/**
 * Đặt lại thật: gửi lại request tính giá với pricingKey nhận được.
 * API báo lỗi thì gọi `onFailed` với response trước khi các assert throw, để flow Retrieve lại PNR cũ ở bước sau.
 */
async function rebookStep(
    { rebookApi, recorder }: RebookFlowApis,
    priced: PricedRebook,
    onFailed: (res: ApiResponse<RB_MODELS.RebookResponse>) => void,
): Promise<RebookedBooking> {
    const { service, validator } = rebookApi;
    const { booking, pricingKey, data: pricing } = priced;
    const { pnrNumber } = booking.request;
    return recorder.subStep(pnrNumber, 1, async () => {
        const request: RB_MODELS.RebookRequest = { ...priced.request, pricingKey };
        const res = await recorder.call(() => service.rebook(request));
        if (res.data) recorder.addOutput(() => createdOutput(res.data?.bookings));
        recorder.addPassNote(rebookPassNote(pnrNumber, res.data?.bookings?.[0]?.pnrNumber));
        if (res.result !== 'Succeeded') onFailed(res);

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, data);
        const rebooked = validator.selectRebooked(request, data);
        validator.validateMatchesPricing(rebooked, pricing, booking.data);
        return { booking, request, data, rebooked };
    });
}

/** Đặt lại báo lỗi: chờ rồi Retrieve lại PNR cũ, booking, hành khách và vé phải giữ nguyên như bước 6 */
async function retrieveAfterFailureStep(
    { rebookApi, retrieveApi, recorder }: RebookFlowApis,
    booking: RetrievedBooking,
    res: ApiResponse<RB_MODELS.RebookResponse>,
): Promise<void> {
    const { pnrNumber } = booking.request;
    await recorder.subStep(pnrNumber, 1, async () => {
        await new Promise((resolve) => setTimeout(resolve, REBOOK_SETTLE_MS));
        const after = await recorder.call(() => retrieveApi.service.retrieve(booking.request));
        if (after.data) recorder.addOutput(() => [bookingText(after.data)]);
        rebookApi.validator.validateUnchangedAfterFailure(pnrNumber, res, booking.data, retrieveApi.validator.validateAll(after));
    });
}

/** Retrieve PNR mới (cùng airline / provider với PNR cũ): status, chuyến bay, giá giống response Rebook; hành khách giống booking cũ */
async function retrieveAfterRebookStep(
    { rebookApi, retrieveApi, recorder }: RebookFlowApis,
    { booking, rebooked }: RebookedBooking,
): Promise<void> {
    const { service, validator } = retrieveApi;
    const request = { ...booking.request, pnrNumber: rebooked.pnrNumber };
    await recorder.subStep(request.pnrNumber, 1, async () => {
        const res = await recorder.call(() => service.retrieve(request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, data);
        rebookApi.validator.validateRetrievedRebooked(rebooked, booking.data, data);
    });
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Đặt lại booking (retrieved = kết quả runBookingFlow; booking HOLD hoặc đã xuất vé theo scenario.rebookOptions.issueTicket):
 * tính giá đặt lại lấy pricingKey, đặt lại thật theo isOldPnr, rồi Retrieve PNR mới.
 * Đặt lại báo lỗi thì Retrieve PNR cũ để kiểm booking còn giữ nguyên, sau đó fail vì lỗi đặt lại.
 * Booking flow tạo nhiều PNR thì chỉ đặt lại PNR cuối, các PNR khác giữ nguyên.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 */
export async function runRebookFlow(
    apis: RebookFlowApis,
    retrieved: RetrievedBooking[],
    { rebookOptions }: RebookScenario,
    firstStep = 1,
): Promise<RebookedBooking> {
    const { recorder } = apis;
    const booking = retrieved[retrieved.length - 1];
    if (!booking) throw new Error('[RebookFlow] No retrieved booking to rebook');
    if (!rebookOptions) throw new Error('[RebookFlow] Scenario has no rebookOptions');

    const priced = await recorder.step(`${firstStep}. Rebook pricing`, () => pricingStep(apis, booking, rebookOptions.isOldPnr));

    const retrieveTitle = `${firstStep + 2}. Retrieve booking`;
    const failed: { res?: ApiResponse<RB_MODELS.RebookResponse> } = {};
    let rebooked: RebookedBooking;
    try {
        rebooked = await recorder.step(`${firstStep + 1}. Rebook`, () =>
            rebookStep(apis, priced, (res) => { failed.res = res; }),
        );
    } catch (rebookError) {
        const { res } = failed;
        if (res) {
            // Lỗi của bước Retrieve đã được recorder ghi vào log; test vẫn phải fail vì lỗi đặt lại
            await recorder.step(retrieveTitle, () => retrieveAfterFailureStep(apis, booking, res)).catch(() => undefined);
        }
        throw rebookError;
    }
    await recorder.step(retrieveTitle, () => retrieveAfterRebookStep(apis, rebooked));
    return rebooked;
}
