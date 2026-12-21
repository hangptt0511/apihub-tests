import type { BookingService } from '../services/booking.service';
import type { TicketIssueValidator } from '../validators/ticket-issue.validator';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { IssuedBooking } from '../models/ticket-issue.model';
import { buildTicketIssueRequest } from '../utils/flight.utils';
import type { ApiRecorder } from '../core/api-recorder';
import type { FlightContext } from '../core/flight-context';
import type { RetrievedBooking } from './retrieve.step';
import { bookingText } from '../utils/step-log.util';

type ApiFeature<S, V> = { service: S; validator: V };

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface TicketFlowApis {
    flightContext: FlightContext;
    issueApi: ApiFeature<BookingService, TicketIssueValidator>;
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* MP_RT có 2 PNR nên mỗi bước lặp qua mọi booking đã tạo.            */
/* ------------------------------------------------------------------ */

async function issueStep(
    { flightContext, issueApi, recorder }: TicketFlowApis,
    retrieved: RetrievedBooking[],
): Promise<IssuedBooking[]> {
    const issued: IssuedBooking[] = [];
    for (const { request: retrieveReq, data: booking } of retrieved) {
        // Nhiều PNR: mỗi PNR một bước con ('7.1 Ticket issue ABC123'); một PNR: '7 ticket issue ABC123'
        await recorder.subStep(retrieveReq.pnrNumber, retrieved.length, async () => {
            const request = buildTicketIssueRequest(retrieveReq, booking);
            const res = await recorder.call(() => issueApi.service.issue(request));
            if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

            const data = issueApi.validator.validateAll(res);
            issueApi.validator.validateMatchesRequest(request, data);
            issueApi.validator.validateIssued(data);
            issueApi.validator.validateTicketCount(request, booking, data);
            issued.push(issueApi.validator.selectAndStore(data, flightContext));
        });
    }
    return issued;
}

/**
 * Retrieve lại các PNR đã xuất vé: booking phải ở trạng thái đã xuất vé và có đủ số vé của Ticket issue.
 * Dùng lại request Retrieve của booking flow (cùng PNR + hãng).
 */
async function retrieveAfterIssueStep(
    { retrieveApi, recorder }: TicketFlowApis,
    retrieved: RetrievedBooking[],
    issued: IssuedBooking[],
): Promise<RetrievedBooking[]> {
    const result: RetrievedBooking[] = [];
    for (const issuedBooking of issued) {
        const request = retrieved.find((r) => r.request.pnrNumber === issuedBooking.pnrNumber)?.request;
        if (!request) {
            throw new Error(`[TicketFlow] PNR ${issuedBooking.pnrNumber} was issued but not retrieved in booking flow`);
        }
        // Nhiều PNR: mỗi PNR một bước con ('8.1 Retrieve booking ABC123'); một PNR: '8 retrieve booking ABC123'
        await recorder.subStep(request.pnrNumber, issued.length, async () => {
            const res = await recorder.call(() => retrieveApi.service.retrieve(request));
            if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

            const data = retrieveApi.validator.validateAll(res);
            retrieveApi.validator.validateMatchesRequest(request, data);
            retrieveApi.validator.validateTicketIssued(request, issuedBooking, data);
            result.push({ request, data });
        });
    }
    return result;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Xuất vé cho mọi booking đã Retrieve ở bước cuối của booking flow (retrieved = kết quả runBookingFlow),
 * rồi Retrieve lại các PNR đã xuất vé để kiểm tra trạng thái và số vé.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 */
export async function runTicketFlow(apis: TicketFlowApis, retrieved: RetrievedBooking[], firstStep = 1): Promise<IssuedBooking[]> {
    const issued = await apis.recorder.step(`${firstStep}. Ticket issue`, () => issueStep(apis, retrieved));
    await apis.recorder.step(`${firstStep + 1}. Retrieve booking`, () => retrieveAfterIssueStep(apis, retrieved, issued));
    return issued;
}
