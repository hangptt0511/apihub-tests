import type { BookingService } from '../services/booking.service';
import type { ManagerBookingService } from '../services/manager-booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { VoidTicketValidator } from '../validators/void-ticket.validator';
import type { VoidTicketRequest, VoidTicketResponse } from '../models/void-ticket.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse } from '../core/types';
import type { BookingScenario } from '../data/booking.data';
import type { RetrievedBooking } from './retrieve.step';
import {
    allTicketNumbersOf, flightTicketNumbersOf, flightTicketNumbersOfTraveler, hasAddOns, serviceTicketNumbersOf, withServiceTicketsOf,
} from '../utils/refund.util';
import { bookingTag } from '../utils/flight.utils';
import { bookingText, voidInput, voidOutput, voidPassNote } from '../utils/step-log.util';
import { selectedVoidTicketsOf } from '../utils/void.util';

type ApiFeature<S, V> = { service: S; validator: V };

/** Chờ trước khi Retrieve lại sau khi void báo lỗi: lệnh void gửi sang hãng có thể xong sau khi API đã trả lỗi */
const VOID_SETTLE_MS = 5_000;

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface VoidFlowApis {
    voidApi: ApiFeature<ManagerBookingService, VoidTicketValidator>;
    /** Retrieve lại PNR sau khi void, hoặc khi void báo lỗi để kiểm booking còn giữ nguyên */
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/** Phần scenario quyết định vé cần void và lỗi kỳ vọng */
export type VoidScenario = Pick<BookingScenario, 'travelers' | 'voidOptions' | 'voidExpectedError' | 'seatOfferRequests' | 'ancillaryOfferRequests'>;

/** Kết quả void: request đã gửi + data đã validate */
export interface VoidedBooking {
    booking: RetrievedBooking;
    request: VoidTicketRequest;
    data: VoidTicketResponse;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* Mỗi flow chỉ void vé của 1 PNR.                                     */
/* ------------------------------------------------------------------ */

/**
 * Dựng request void từ vé của Retrieve theo scenario.voidOptions; vé dịch vụ là vé riêng, gửi số vé cùng vé FLIGHT:
 * void tất cả = mọi vé của booking, void một phần = vé FLIGHT + vé dịch vụ của các khách được chọn.
 * Không tìm thấy vé FLIGHT cần void, hoặc booking có add-on mà không có vé dịch vụ, thì dừng flow
 */
function buildVoidRequest(
    validator: VoidTicketValidator,
    { request: { pnrNumber, airline }, data }: RetrievedBooking,
    scenario: VoidScenario,
): VoidTicketRequest {
    const { travelers, voidOptions } = scenario;
    if (!voidOptions) throw new Error('[VoidFlow] Scenario has no voidOptions');
    const { selection, cancelPnr } = voidOptions;
    if (hasAddOns(scenario)) validator.validateHasServiceTickets(pnrNumber, serviceTicketNumbersOf(data));

    if (selection.scope === 'ALL') {
        validator.validateHasTickets(pnrNumber, 'the booking', flightTicketNumbersOf(data));
        return { pnrNumber, airline, voidAllTicket: true, listTicket: allTicketNumbersOf(data), cancelPnr };
    }
    const flightTickets = selection.travelerIds.flatMap((id) => {
        const traveler = travelers.find((t) => t.id === id);
        if (!traveler) throw new Error(`[VoidFlow] voidOptions points to traveler "${id}" which is not in the scenario`);
        const tickets = flightTicketNumbersOfTraveler(data, travelers, traveler);
        validator.validateHasTickets(pnrNumber, `traveler ${id} (${traveler.travelerType})`, tickets);
        return tickets;
    });
    return { pnrNumber, airline, voidAllTicket: false, listTicket: withServiceTicketsOf(data, flightTickets), cancelPnr };
}

/**
 * Void vé thật. Mọi vé đã chọn (FLIGHT và dịch vụ) phải có ticketType OPEN ở Retrieve trước đó, không thì dừng, không gọi API.
 * Scenario có voidExpectedError (negative case): API phải trả đúng lỗi đó, bước trả null.
 * API báo lỗi, hoặc là negative case, thì gọi `onUnchanged` với response trước khi các assert throw,
 * để flow Retrieve lại ở bước sau và kiểm booking giữ nguyên.
 */
async function voidStep(
    { voidApi, recorder }: VoidFlowApis,
    booking: RetrievedBooking,
    scenario: VoidScenario,
    onUnchanged: (res: ApiResponse<VoidTicketResponse>) => void,
): Promise<VoidedBooking | null> {
    const { service, validator } = voidApi;
    const { pnrNumber } = booking.request;
    // subStep chỉ để gắn PNR vào hàng log ('7 void ticket ABC123')
    return recorder.subStep(pnrNumber, 1, async () => {
        const request = buildVoidRequest(validator, booking, scenario);
        const tickets = selectedVoidTicketsOf(booking.data, request.listTicket);
        validator.validateTicketsVoidable(pnrNumber, tickets);
        const expected = scenario.voidExpectedError;
        recorder.addPassNote(voidPassNote(tickets, expected));

        const res = await recorder.call(() => service.void(request), {
            input: () => voidInput(request, tickets, allTicketNumbersOf(booking.data).length),
            ...(expected && { expected }),
        });
        if (res.data) recorder.addOutput(() => voidOutput(res.data));
        if (expected || res.result !== 'Succeeded') onUnchanged(res);
        if (expected) {
            validator.validateExpectedError(res, expected, `${bookingTag(pnrNumber)} partial void`);
            return null;
        }

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, data);
        return { booking, request, data };
    });
}

/** Void báo lỗi (kể cả lỗi kỳ vọng): chờ rồi Retrieve lại PNR, booking và vé phải giữ nguyên như trước khi void */
async function retrieveUnchangedStep(
    { voidApi, retrieveApi, recorder }: VoidFlowApis,
    booking: RetrievedBooking,
    voidResponse: ApiResponse<VoidTicketResponse>,
): Promise<void> {
    const { pnrNumber } = booking.request;
    await recorder.subStep(pnrNumber, 1, async () => {
        await new Promise((resolve) => setTimeout(resolve, VOID_SETTLE_MS));
        const res = await recorder.call(() => retrieveApi.service.retrieve(booking.request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);
        voidApi.validator.validateUnchangedAfterFailure(pnrNumber, voidResponse, booking.data, retrieveApi.validator.validateAll(res));
    });
}

/** Retrieve lại PNR đã void: vé đã void không còn hiệu lực, vé không chọn giữ nguyên; void tất cả thì booking là VOIDED, cancelPnr thì booking đã huỷ */
async function retrieveAfterVoidStep(
    { retrieveApi, recorder }: VoidFlowApis,
    { booking, request: { listTicket, voidAllTicket, cancelPnr } }: VoidedBooking,
): Promise<void> {
    const { service, validator } = retrieveApi;
    const { request } = booking;
    await recorder.subStep(request.pnrNumber, 1, async () => {
        const res = await recorder.call(() => service.retrieve(request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

        const data = validator.validateAllVoided(res);
        // Void hết vé thì airline có thể không còn giữ nguyên (chưa có tài liệu) nên không so
        validator.validateMatchesRequest(request, data, { skipAirline: voidAllTicket });
        validator.validateVoided(request.pnrNumber, listTicket, booking.data, data, { voidAll: voidAllTicket, cancelPnr });
    });
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Void vé của booking đã xuất vé (retrieved = kết quả runBookingFlow với issueTicket = true) theo scenario.voidOptions,
 * rồi Retrieve lại PNR. Void báo lỗi thì vẫn Retrieve để kiểm booking còn giữ nguyên, sau đó fail vì lỗi void.
 * Scenario có voidExpectedError là negative case: void phải báo đúng lỗi đó, booking giữ nguyên, trả null, test pass.
 * Booking flow tạo nhiều PNR thì chỉ void vé của PNR cuối, các PNR khác giữ nguyên.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 */
export async function runVoidFlow(
    apis: VoidFlowApis,
    retrieved: RetrievedBooking[],
    scenario: VoidScenario,
    firstStep = 1,
): Promise<VoidedBooking | null> {
    const { recorder } = apis;
    const booking = retrieved[retrieved.length - 1];
    if (!booking) throw new Error('[VoidFlow] No retrieved booking to void');

    const retrieveTitle = `${firstStep + 1}. Retrieve booking`;
    const unchanged: { res?: ApiResponse<VoidTicketResponse> } = {};
    let voided: VoidedBooking | null;
    try {
        voided = await recorder.step(`${firstStep}. Void ticket`, () =>
            voidStep(apis, booking, scenario, (res) => { unchanged.res = res; }),
        );
    } catch (voidError) {
        const { res } = unchanged;
        if (res) {
            // Lỗi của bước Retrieve đã được recorder ghi vào log; test vẫn phải fail vì lỗi void
            await recorder.step(retrieveTitle, () => retrieveUnchangedStep(apis, booking, res)).catch(() => undefined);
        }
        throw voidError;
    }
    await recorder.step(retrieveTitle, async () => {
        if (voided) return retrieveAfterVoidStep(apis, voided);
        if (unchanged.res) return retrieveUnchangedStep(apis, booking, unchanged.res);
    });
    return voided;
}
