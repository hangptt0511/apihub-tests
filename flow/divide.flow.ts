import type { BookingService } from '../services/booking.service';
import type { ManagerBookingService } from '../services/manager-booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { DivideBookingValidator } from '../validators/divide-booking.validator';
import type { DivideBookingRequest, DivideBookingResponse } from '../models/divide-booking.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse } from '../core/types';
import type { BookingScenario } from '../data/booking.data';
import type { RetrievedBooking } from './retrieve.step';
import { divideTravelersOf, movedTravelersOf, type DivideTraveler } from '../utils/divide.util';
import { bookingTag } from '../utils/flight.utils';
import { bookingText, divideInput, divideOutput, dividePassNote } from '../utils/step-log.util';

type ApiFeature<S, V> = { service: S; validator: V };

/** Chờ trước khi Retrieve lại sau khi tách báo lỗi: lệnh gửi sang hãng có thể xong sau khi API đã trả lỗi */
const DIVIDE_SETTLE_MS = 5_000;

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface DivideFlowApis {
    divideApi: ApiFeature<ManagerBookingService, DivideBookingValidator>;
    /** Retrieve PNR cũ và PNR mới sau khi tách, hoặc PNR cũ khi tách báo lỗi để kiểm booking còn giữ nguyên */
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/** Phần scenario quyết định hành khách cần tách */
export type DivideScenario = Pick<BookingScenario, 'travelers' | 'divideOptions'>;

/** Kết quả tách: request đã gửi, hành khách sang PNR mới (gồm em bé đi kèm) + data đã validate */
export interface DividedBooking {
    booking: RetrievedBooking;
    request: DivideBookingRequest;
    travelers: DivideTraveler[];
    data: DivideBookingResponse;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* Mỗi flow chỉ tách 1 PNR.                                            */
/* ------------------------------------------------------------------ */

/**
 * Tách hành khách thật. Id gửi lên là travelers[].id của Retrieve, ghép với scenario theo loại khách + họ tên;
 * người lớn có em bé chỉ gửi id người lớn, em bé đi theo sang PNR mới.
 * Không tìm thấy khách hoặc vé FLIGHT của khách thì dừng, không gọi API.
 * Negative (divideOptions.expectFailure, tách riêng em bé): API phải báo lỗi 4xx, bước trả null.
 * API báo lỗi, hoặc là negative case, thì gọi `onUnchanged` với response trước khi các assert throw,
 * để flow Retrieve lại ở bước sau và kiểm booking giữ nguyên.
 */
async function divideStep(
    { divideApi, recorder }: DivideFlowApis,
    booking: RetrievedBooking,
    { travelers, divideOptions }: DivideScenario,
    onUnchanged: (res: ApiResponse<DivideBookingResponse>) => void,
): Promise<DividedBooking | null> {
    const { service, validator } = divideApi;
    const { pnrNumber, airline } = booking.request;
    if (!divideOptions) throw new Error('[DivideFlow] Scenario has no divideOptions');
    // subStep chỉ để gắn PNR vào hàng log ('7 divide booking ABC123')
    return recorder.subStep(pnrNumber, 1, async () => {
        const selected = divideTravelersOf(booking.data, travelers, divideOptions.travelerIds);
        const moved = movedTravelersOf(booking.data, travelers, selected);
        const expectFailure = !!divideOptions.expectFailure;
        validator.validateTravelersFound(pnrNumber, booking.data, moved);
        const request: DivideBookingRequest = {
            pnrNumber,
            airline,
            travelers: selected.map(({ booking: t }) => ({ id: String(t?.id) })),
        };

        const res = await recorder.call(() => service.divide(request), {
            input: () => divideInput(selected, booking.data.travelers?.length ?? 0),
        });
        if (res.data) recorder.addOutput(() => divideOutput(res.data));
        recorder.addPassNote(dividePassNote(moved, res.data?.newPnrNumber, expectFailure));
        if (expectFailure || res.result !== 'Succeeded') onUnchanged(res);
        if (expectFailure) {
            validator.validateExpectedFailure(res, `${bookingTag(pnrNumber)} divide infant only`);
            return null;
        }

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, data);
        return { booking, request, travelers: moved, data };
    });
}

/** Tách báo lỗi: chờ rồi Retrieve lại PNR, booking, hành khách và vé phải giữ nguyên như trước khi tách */
async function retrieveUnchangedStep(
    { divideApi, retrieveApi, recorder }: DivideFlowApis,
    booking: RetrievedBooking,
    divideResponse: ApiResponse<DivideBookingResponse>,
): Promise<void> {
    const { pnrNumber } = booking.request;
    await recorder.subStep(pnrNumber, 1, async () => {
        await new Promise((resolve) => setTimeout(resolve, DIVIDE_SETTLE_MS));
        const res = await recorder.call(() => retrieveApi.service.retrieve(booking.request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);
        divideApi.validator.validateUnchangedAfterFailure(pnrNumber, divideResponse, booking.data, retrieveApi.validator.validateAll(res));
    });
}

/**
 * Retrieve PNR cũ rồi PNR mới (cùng airline / provider với PNR cũ).
 * PNR cũ còn các khách không tách; PNR mới có đúng các khách đã tách; status, chuyến bay giữ nguyên
 */
async function retrieveAfterDivideStep(
    { divideApi, retrieveApi, recorder }: DivideFlowApis,
    { booking, travelers, data: divided }: DividedBooking,
): Promise<void> {
    const { service, validator } = retrieveApi;
    const oldRequest = booking.request;
    const newRequest = { ...booking.request, pnrNumber: divided.newPnrNumber };

    await recorder.subStep(oldRequest.pnrNumber, 2, async () => {
        const res = await recorder.call(() => service.retrieve(oldRequest));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);
        const data = validator.validateAllDivided(res);
        validator.validateMatchesRequest(oldRequest, data);
        divideApi.validator.validateOldBooking(oldRequest.pnrNumber, booking.data, data, travelers);
    });
    await recorder.subStep(newRequest.pnrNumber, 2, async () => {
        const res = await recorder.call(() => service.retrieve(newRequest));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);
        const data = validator.validateAllDivided(res);
        validator.validateMatchesRequest(newRequest, data);
        divideApi.validator.validateNewBooking(newRequest.pnrNumber, booking.data, data, travelers);
    });
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Tách hành khách của booking đã xuất vé (retrieved = kết quả runBookingFlow với issueTicket = true)
 * theo scenario.divideOptions ra PNR mới, rồi Retrieve PNR cũ và PNR mới.
 * Tách báo lỗi thì vẫn Retrieve PNR cũ để kiểm booking còn giữ nguyên, sau đó fail vì lỗi tách.
 * Negative (tách riêng em bé): tách phải báo lỗi, booking giữ nguyên, trả null, test pass.
 * Booking flow tạo nhiều PNR thì chỉ tách PNR cuối, các PNR khác giữ nguyên.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 */
export async function runDivideFlow(
    apis: DivideFlowApis,
    retrieved: RetrievedBooking[],
    scenario: DivideScenario,
    firstStep = 1,
): Promise<DividedBooking | null> {
    const { recorder } = apis;
    const booking = retrieved[retrieved.length - 1];
    if (!booking) throw new Error('[DivideFlow] No retrieved booking to divide');

    const retrieveTitle = `${firstStep + 1}. Retrieve booking`;
    const unchanged: { res?: ApiResponse<DivideBookingResponse> } = {};
    let divided: DividedBooking | null;
    try {
        divided = await recorder.step(`${firstStep}. Divide booking`, () =>
            divideStep(apis, booking, scenario, (res) => { unchanged.res = res; }),
        );
    } catch (divideError) {
        const { res } = unchanged;
        if (res) {
            // Lỗi của bước Retrieve đã được recorder ghi vào log; test vẫn phải fail vì lỗi tách
            await recorder.step(retrieveTitle, () => retrieveUnchangedStep(apis, booking, res)).catch(() => undefined);
        }
        throw divideError;
    }
    await recorder.step(retrieveTitle, async () => {
        if (divided) return retrieveAfterDivideStep(apis, divided);
        if (unchanged.res) return retrieveUnchangedStep(apis, booking, unchanged.res);
    });
    return divided;
}
