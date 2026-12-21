import type { BookingService } from '../services/booking.service';
import type { ManagerBookingService } from '../services/manager-booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { RefundPricingValidator } from '../validators/refund-pricing.validator';
import type { RefundBookingValidator } from '../validators/refund-booking.validator';
import type * as RF_MODELS from '../models/refund.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse } from '../core/types';
import type { RetrievedBooking } from './retrieve.step';
import type { BookingScenario } from '../data/booking.data';
import { pickRandomSubset } from '../data/random-name.data';
import {
    allTicketNumbersOf, buildPricingRefundRequest, flightTicketNumbersOf, flightTicketNumbersOfTraveler, hasAddOns, requiresFullRefund,
    serviceTicketNumbersOf, withServiceTicketsOf,
} from '../utils/refund.util';
import { bookingTag } from '../utils/flight.utils';
import { bookingText, refundInput, refundOutput } from '../utils/step-log.util';

type ApiFeature<S, V> = { service: S; validator: V };

/** Chờ trước khi Retrieve lại sau khi hoàn vé báo lỗi: lệnh hoàn gửi sang hãng có thể xong sau khi API đã trả lỗi */
const REFUND_SETTLE_MS = 5_000;

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface RefundFlowApis {
    refundPricingApi: ApiFeature<ManagerBookingService, RefundPricingValidator>;
    refundApi: ApiFeature<ManagerBookingService, RefundBookingValidator>;
    /** Retrieve lại PNR sau khi hoàn vé (bước cuối), hoặc khi hoàn vé báo lỗi để kiểm booking còn giữ nguyên */
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/** Phần scenario quyết định vé cần hoàn */
export type RefundScenario = Pick<
    BookingScenario,
    'provider' | 'travelers' | 'refundSelection' | 'refundExpectedPricingError' | 'seatOfferRequests' | 'ancillaryOfferRequests'
>;

/** Kết quả tính giá hoàn: request đã gửi và các vé cần hoàn, data đã validate và pricingKey cho bước hoàn vé */
interface PricedRefund {
    booking: RetrievedBooking;
    request: RF_MODELS.PricingRefundRequest;
    /** Số vé cần hoàn (FLIGHT + dịch vụ): vé đã chọn, hoặc mọi vé của booking khi hoàn tất cả (request không có listTicket) */
    tickets: string[];
    data: RF_MODELS.PricingRefundResponse;
    pricingKey: string;
}

/** Kết quả hoàn vé: request đã gửi + data đã validate */
export interface RefundedBooking {
    booking: RetrievedBooking;
    request: RF_MODELS.SaveRefundRequest;
    /** Số vé (FLIGHT + dịch vụ) đã yêu cầu hoàn */
    tickets: string[];
    data: RF_MODELS.SaveRefundResponse;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* Mỗi flow chỉ hoàn vé của 1 PNR.                                     */
/* ------------------------------------------------------------------ */

/**
 * Vé cần hoàn theo scenario.refundSelection. Vé dịch vụ là vé riêng, gửi số vé cùng vé FLIGHT:
 * ALL = mọi vé của booking; PARTIAL = vé FLIGHT + vé dịch vụ của các hành khách đã khai báo;
 * không khai báo thì chọn ngẫu nhiên 1 hoặc nhiều vé FLIGHT, rồi thêm vé dịch vụ của cùng hành khách
 * (không hoàn riêng vé dịch vụ)
 */
function selectTickets(
    validator: RefundPricingValidator,
    booking: RetrievedBooking,
    flightTickets: string[],
    { travelers, refundSelection }: RefundScenario,
): string[] {
    if (!refundSelection) return withServiceTicketsOf(booking.data, pickRandomSubset(flightTickets));
    if (refundSelection.scope === 'ALL') return allTicketNumbersOf(booking.data);
    const selected = refundSelection.travelerIds.flatMap((id) => {
        const traveler = travelers.find((t) => t.id === id);
        if (!traveler) throw new Error(`[RefundFlow] refundSelection points to traveler "${id}" which is not in the scenario`);
        const tickets = flightTicketNumbersOfTraveler(booking.data, travelers, traveler);
        validator.validateHasTravelerTickets(booking.request.pnrNumber, traveler, tickets);
        return tickets;
    });
    return withServiceTicketsOf(booking.data, selected);
}

/**
 * Tính giá hoàn, nhận pricingKey. Provider bắt buộc hoàn tất cả (1G) thì gửi refundAllTicket = true,
 * còn lại gửi listTicket gồm các vé chọn bằng selectTickets.
 * Scenario có refundExpectedPricingError thì chỉ kiểm lỗi kỳ vọng và trả null để dừng flow
 */
async function pricingStep(
    { refundPricingApi, recorder }: RefundFlowApis,
    booking: RetrievedBooking,
    scenario: RefundScenario,
): Promise<PricedRefund | null> {
    const { service, validator } = refundPricingApi;
    const { pnrNumber } = booking.request;
    const expected = scenario.refundExpectedPricingError;
    const refundAll = requiresFullRefund(scenario.provider) && scenario.refundSelection?.scope !== 'PARTIAL';
    // subStep chỉ để gắn PNR vào hàng log ('7 refund pricing ABC123')
    return recorder.subStep(pnrNumber, 1, async () => {
        const flightTickets = flightTicketNumbersOf(booking.data);
        validator.validateHasFlightTickets(pnrNumber, flightTickets);
        if (hasAddOns(scenario)) validator.validateHasServiceTickets(pnrNumber, serviceTicketNumbersOf(booking.data));
        const tickets = refundAll ? allTicketNumbersOf(booking.data) : selectTickets(validator, booking, flightTickets, scenario);

        const request = buildPricingRefundRequest(booking.request, tickets, refundAll);
        const res = await recorder.call(() => service.pricingRefund(request), {
            input: () => refundInput(tickets, allTicketNumbersOf(booking.data).length, refundAll),
            ...(expected && { expected: { status: expected.status, code: expected.code, data: expected.data } }),
        });
        recorder.addOutput(() => refundOutput(res.data?.refundTickets));
        if (expected) {
            validator.validateExpectedError(res, expected, `${bookingTag(pnrNumber)} refund pricing`);
            return null;
        }

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, tickets, data);
        return { booking, request, tickets, data, pricingKey: validator.selectPricingKey(pnrNumber, data) };
    });
}

/**
 * Hoàn vé thật: gửi lại request tính giá với pricingKey nhận được.
 * API báo lỗi thì gọi `onFailed` với response trước khi các assert throw, để flow Retrieve lại booking ở bước sau.
 */
async function refundStep(
    { refundApi, recorder }: RefundFlowApis,
    priced: PricedRefund,
    onFailed: (res: ApiResponse<RF_MODELS.SaveRefundResponse>) => void,
): Promise<RefundedBooking> {
    const { service, validator } = refundApi;
    const { booking, tickets, data: pricing, pricingKey } = priced;
    const { pnrNumber } = booking.request;
    return recorder.subStep(pnrNumber, 1, async () => {
        const request: RF_MODELS.SaveRefundRequest = { ...priced.request, pricingKey };
        // Không in out: vé và tiền được so với bước tính giá, lệch thì dòng lỗi đã có giá trị
        const res = await recorder.call(() => service.refund(request));
        if (res.result !== 'Succeeded') onFailed(res);

        const data = validator.validateAll(res);
        validator.validateMatchesRequest(request, tickets, data);
        validator.validateMatchesPricing(pnrNumber, pricing, data);
        return { booking, request, tickets, data };
    });
}

/** Hoàn vé báo lỗi: chờ rồi Retrieve lại PNR, booking và vé phải giữ nguyên như trước khi hoàn */
async function retrieveAfterFailureStep(
    { refundApi, retrieveApi, recorder }: RefundFlowApis,
    booking: RetrievedBooking,
    res: ApiResponse<RF_MODELS.SaveRefundResponse>,
): Promise<void> {
    const { pnrNumber } = booking.request;
    await recorder.subStep(pnrNumber, 1, async () => {
        await new Promise((resolve) => setTimeout(resolve, REFUND_SETTLE_MS));
        const after = await recorder.call(() => retrieveApi.service.retrieve(booking.request));
        if (after.data) recorder.addOutput(() => [bookingText(after.data)]);
        refundApi.validator.validateUnchangedAfterFailure(
            pnrNumber,
            res,
            booking.data,
            retrieveApi.validator.validateAll(after),
        );
    });
}

/** Retrieve lại PNR đã hoàn vé: vé đã hoàn có ticketType RFND, vé không chọn giữ nguyên, status theo hãng (VN TICKETED, 9G HOLD), systemStatus REFUNDED (hoàn hết vé) hoặc giống status (hoàn một phần); refundAllTicket (1G) thì booking có status CANCEL, airline UNKNOWN, không còn vé */
async function retrieveAfterRefundStep(
    { retrieveApi, recorder }: RefundFlowApis,
    { booking, tickets, request: { refundAllTicket = false } }: RefundedBooking,
): Promise<void> {
    const { service, validator } = retrieveApi;
    const { request } = booking;
    await recorder.subStep(request.pnrNumber, 1, async () => {
        const res = await recorder.call(() => service.retrieve(request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

        const data = validator.validateAllRefunded(res);
        validator.validateMatchesRequest(request, data, { skipAirline: refundAllTicket });
        validator.validateRefunded(request.pnrNumber, tickets, booking.data, data, { airline: request.airline, refundAll: refundAllTicket });
    });
}

/** Hoàn vé rồi Retrieve lại PNR. Hoàn vé báo lỗi thì vẫn Retrieve để kiểm booking còn giữ nguyên, sau đó throw lỗi hoàn vé */
async function refundAndRetrieve(apis: RefundFlowApis, priced: PricedRefund, firstStep: number): Promise<RefundedBooking> {
    const { recorder } = apis;
    const retrieveTitle = `${firstStep + 1}. Retrieve booking`;
    const failed: { res?: ApiResponse<RF_MODELS.SaveRefundResponse> } = {};
    let refunded: RefundedBooking;
    try {
        refunded = await recorder.step(`${firstStep}. Refund booking`, () =>
            refundStep(apis, priced, (res) => { failed.res = res; }),
        );
    } catch (refundError) {
        const { res } = failed;
        if (res) {
            // Lỗi của bước Retrieve đã được recorder ghi vào log; test vẫn phải fail vì lỗi hoàn vé
            await recorder.step(retrieveTitle, () => retrieveAfterFailureStep(apis, priced.booking, res)).catch(() => undefined);
        }
        throw refundError;
    }
    await recorder.step(retrieveTitle, () => retrieveAfterRefundStep(apis, refunded));
    return refunded;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Hoàn vé của booking đã xuất vé (retrieved = kết quả runBookingFlow với issueTicket = true):
 * chọn vé (FLIGHT, kèm vé dịch vụ của cùng hành khách) từ response Retrieve theo scenario.refundSelection, không khai báo thì ngẫu nhiên 1 hoặc nhiều vé (provider thuộc FULL_REFUND_PROVIDERS, ví dụ 1G: hoàn tất cả vé), tính giá hoàn lấy pricingKey, hoàn vé thật,
 * cuối cùng Retrieve lại PNR (hoàn vé báo lỗi thì kiểm booking còn giữ nguyên, rồi fail vì lỗi hoàn vé).
 * Booking flow tạo nhiều PNR thì chỉ hoàn vé của PNR cuối, các PNR khác giữ nguyên.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 * scenario: scenario đã chạy booking flow, lấy provider, hành khách, vé cần hoàn và lỗi kỳ vọng.
 * Negative case dừng vì lỗi kỳ vọng ở Refund pricing thì trả null, không hoàn vé thật.
 */
export async function runRefundFlow(
    apis: RefundFlowApis,
    retrieved: RetrievedBooking[],
    scenario: RefundScenario,
    firstStep = 1,
): Promise<RefundedBooking | null> {
    const booking = retrieved[retrieved.length - 1];
    if (!booking) throw new Error('[RefundFlow] No retrieved booking to refund');

    const priced = await apis.recorder.step(`${firstStep}. Refund pricing`, () => pricingStep(apis, booking, scenario));
    if (!priced) return null;
    return refundAndRetrieve(apis, priced, firstStep + 1);
}
