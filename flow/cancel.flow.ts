import type { ManagerBookingService } from '../services/manager-booking.service';
import type { BookingCancelValidator } from '../validators/booking-cancel.validator';
import type { BookingService } from '../services/booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type * as BC_MODELS from '../models/booking-cancel.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { FlightContext } from '../core/flight-context';
import type { RetrievedBooking } from './retrieve.step';
import { bookingText } from '../utils/step-log.util';

type ApiFeature<S, V> = { service: S; validator: V };

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface CancelFlowApis {
    flightContext: FlightContext;
    cancelApi: ApiFeature<ManagerBookingService, BookingCancelValidator>;
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* MP_RT có 2 PNR nên mỗi bước lặp qua mọi booking đã tạo.            */
/* ------------------------------------------------------------------ */

async function cancelStep(
    { flightContext, cancelApi, recorder }: CancelFlowApis,
    retrieved: RetrievedBooking[],
): Promise<BC_MODELS.BookingCancellationResponse[]> {
    const cancelled: BC_MODELS.BookingCancellationResponse[] = [];
    for (const { request: retrieveReq } of retrieved) {
        const request: BC_MODELS.BookingCancellationRequest = {
            pnrNumber: retrieveReq.pnrNumber,
            airline: retrieveReq.airline,
        };
        // Nhiều PNR: mỗi PNR một bước con ('7.1 Cancel booking ABC123'); một PNR: '7 cancel booking ABC123'
        await recorder.subStep(request.pnrNumber, retrieved.length, async () => {
            const res = await recorder.call(() => cancelApi.service.cancel(request));
            if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

            const data = cancelApi.validator.validateAll(res);
            cancelApi.validator.validateMatchesRequest(request, data);
            // Huỷ thành công thì ghi vào context để cleanup không huỷ lại
            cancelApi.validator.selectAndStore(request, data, flightContext);
            cancelled.push(data);
        });
    }
    return cancelled;
}

/**
 * Retrieve lại các PNR vừa huỷ: booking phải ở trạng thái đã huỷ.
 * Dùng lại request Retrieve của booking flow (cùng PNR + hãng).
 */
async function retrieveAfterCancelStep(
    { retrieveApi, recorder }: CancelFlowApis,
    retrieved: RetrievedBooking[],
): Promise<RetrievedBooking[]> {
    const result: RetrievedBooking[] = [];
    for (const { request, data: before } of retrieved) {
        // Nhiều PNR: mỗi PNR một bước con ('8.1 Retrieve booking ABC123'); một PNR: '8 retrieve booking ABC123'
        await recorder.subStep(request.pnrNumber, retrieved.length, async () => {
            const res = await recorder.call(() => retrieveApi.service.retrieve(request));
            if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

            const data = retrieveApi.validator.validateAllCancelled(res);
            retrieveApi.validator.validateMatchesRequest(request, data);
            retrieveApi.validator.validateCancelled(request.pnrNumber, before, data);
            result.push({ request, data });
        });
    }
    return result;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Huỷ mọi booking đã Retrieve ở bước cuối của booking flow (retrieved = kết quả runBookingFlow, trạng thái HOLD),
 * rồi Retrieve lại để kiểm tra booking đã ở trạng thái huỷ.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 */
export async function runCancelFlow(
    apis: CancelFlowApis,
    retrieved: RetrievedBooking[],
    firstStep = 1,
): Promise<BC_MODELS.BookingCancellationResponse[]> {
    const cancelled = await apis.recorder.step(`${firstStep}. Cancel booking`, () => cancelStep(apis, retrieved));
    await apis.recorder.step(`${firstStep + 1}. Retrieve booking`, () => retrieveAfterCancelStep(apis, retrieved));
    return cancelled;
}
