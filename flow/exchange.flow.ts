import type { FlightService } from '../services/flight.service';
import type { BookingService } from '../services/booking.service';
import type { ManagerBookingService } from '../services/manager-booking.service';
import type { FlightSearchByPnrValidator } from '../validators/flight-search-by-pnr.validator';
import type { ExchangePricingValidator } from '../validators/exchange-pricing.validator';
import type { ExchangeBookingValidator } from '../validators/exchange-booking.validator';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type * as EX_MODELS from '../models/exchange-issue-booking.model';
import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse, ExpectedResponse } from '../core/types';
import type { ExchangeOptions } from '../data/booking.data';
import type { RetrievedBooking } from './retrieve.step';
import { accountingLogStep, type KibanaLogApi } from './kibana-log.step';
import { EXCHANGE_DATE_SHIFT_DAYS } from '../data/booking-retry.data';
import { bookingTag, type TripCandidate } from '../utils/flight.utils';
import { bookingText, exchangedOutput, exchangeInput, exchangePricingOutput, offerText, searchByPnrInput } from '../utils/step-log.util';
import {
    addDays,
    buildPricingExchangeRequest,
    buildSearchByPnrRequest,
    exchangeFareFilterOf,
    exchangeTargetOf,
    type ExchangeTarget,
} from '../utils/exchange.util';

type ApiFeature<S, V> = { service: S; validator: V };

/** Chờ trước khi Retrieve lại sau khi đổi vé báo lỗi: lệnh đổi gửi sang hãng có thể xong sau khi API đã trả lỗi */
const EXCHANGE_SETTLE_MS = 5_000;

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface ExchangeFlowApis {
    flightByPnrApi: ApiFeature<FlightService, FlightSearchByPnrValidator>;
    exchangePricingApi: ApiFeature<ManagerBookingService, ExchangePricingValidator>;
    exchangeApi: ApiFeature<ManagerBookingService, ExchangeBookingValidator>;
    /** Retrieve lại PNR sau khi đổi vé (bước cuối), hoặc khi đổi vé báo lỗi để kiểm booking còn giữ nguyên */
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    kibanaLogApi: KibanaLogApi;
    recorder: ApiRecorder;
}

/** Tuỳ chọn của case (scenario.exchangeOptions); bỏ trống = đổi vé đúng phạm vi hãng hỗ trợ, hạng mới >= hạng cũ */
export type ExchangeFlowOptions = ExchangeOptions;

/** Booking đã xuất vé kèm phần cần đổi và chuyến mới đã chọn */
interface ExchangeSelection {
    booking: RetrievedBooking;
    target: ExchangeTarget;
    offer: TripCandidate;
}

/** Kết quả tính giá đổi vé: request đã gửi, data đã validate và pricingKey để gửi lại ở bước đổi vé */
interface PricedExchange extends ExchangeSelection {
    request: EX_MODELS.PricingExchangeIssueBookingRequest;
    data: EX_MODELS.PricingExchangeIssueBookingResponse;
    pricingKey: string;
}

/** Kết quả đổi vé: request đã gửi + data đã validate */
export interface ExchangedBooking {
    booking: RetrievedBooking;
    request: EX_MODELS.PricingExchangeIssueBookingRequest;
    data: EX_MODELS.ExchangeIssueBookingResponse;
    /** traceId của lần gọi đổi vé, để tra webhook kế toán */
    traceId: string;
    /** Response bước tính giá, để kiểm phí đổi trong booking mới */
    pricing: EX_MODELS.PricingExchangeIssueBookingResponse;
}

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Mỗi bước chạy qua recorder.step; recorder.call lấy tên bước từ đó. */
/* Mỗi flow chỉ đổi 1 itinerary (VJ) hoặc 1 segment (hãng khác) của 1 PNR. */
/* ------------------------------------------------------------------ */

/**
 * Tìm chuyến mới theo PNR cho phần cần đổi: cùng tuyến, cùng hãng, ngày bay dời theo EXCHANGE_DATE_SHIFT_DAYS.
 * VN, 9G: chỉ nhận hạng vé có level >= hạng hiện tại (EXCHANGE_FARE_CLASSES).
 * Mọi hãng, mọi case nhận cả chuyến bay thẳng lẫn chuyến nối.
 * Ngày không có chuyến phù hợp thì thử ngày tiếp theo; hết ngày thì fail cứng
 * (case nâng / hạ hạng thì skip: thiếu chuyến đúng hạng là do dữ liệu môi trường).
 * Negative hạng không được đổi (blockedClassOnly): không lọc hạng; API trả đúng lỗi kỳ vọng ngay ở bước này thì
 * kiểm lỗi và trả null để dừng flow.
 */
async function searchOfferByPnr(
    { flightByPnrApi, recorder }: ExchangeFlowApis,
    { request: retrieveReq }: RetrievedBooking,
    target: ExchangeTarget,
    { blockedClassOnly = false, newFareClass = 'notLower', expectedError }: ExchangeFlowOptions,
): Promise<TripCandidate | null> {
    const { service, validator } = flightByPnrApi;
    const criteria = [{ airline: retrieveReq.airline }];
    const acceptFare = exchangeFareFilterOf(retrieveReq.airline, target, blockedClassOnly ? 'any' : newFareClass);

    for (const [i, shift] of EXCHANGE_DATE_SHIFT_DAYS.entries()) {
        const request = buildSearchByPnrRequest(retrieveReq, target, shift);
        const trips = { originDestinations: request.originDestinations ?? [] };
        const res = await recorder.call(() => service.searchByPnr(request), {
            input: () => searchByPnrInput(target, addDays(target.departureDate, shift)),
        });

        // Lỗi kỳ vọng có thể đến ở bước này hoặc Exchange pricing (specs/flows/exchange.md Đ1.Q2): chỉ dừng khi đúng status
        if (blockedClassOnly && expectedError && Number(res.status) === expectedError.status) {
            recorder.markLastCallExpected({ status: expectedError.status, code: expectedError.code, data: expectedError.data });
            validator.validateExpectedError(res, expectedError, `${bookingTag(retrieveReq.pnrNumber)} flight search by PNR`);
            return null;
        }

        let candidates: TripCandidate[][] = [[]];
        if (!validator.hasNoOffers(res)) {
            const offers = validator.validateAll(res);
            candidates = validator.selectCandidates(trips, offers, { criteriaPerTrip: criteria, acceptFare, max: offers.length });
        }

        if (candidates[0].length === 0 && i < EXCHANGE_DATE_SHIFT_DAYS.length - 1) {
            recorder.markLastCallRetried();
            continue;
        }
        const tried = EXCHANGE_DATE_SHIFT_DAYS.map((s) => `+${s}`).join(', ');
        const classNote = newFareClass === 'notLower' ? '' : ` to a ${newFareClass} fare class`;
        if (newFareClass !== 'notLower') {
            validator.skipIfNoFareClassOffer(
                candidates[0].length > 0,
                `No exchange offer${classNote} than ${target.fareClasses.join(', ') || '-'} (dates tried: ${tried})`,
            );
        }
        validator.validateHasCandidates(
            trips,
            candidates,
            criteria,
            `to exchange${classNote} from fare class ${target.fareClasses.join(', ') || '-'} (dates tried: ${tried})`,
        );
        const offer = candidates[0][0];
        recorder.addOutput(() => [offerText(offer)]);
        validator.validateSelectedOffer(retrieveReq.pnrNumber, offer);
        return offer;
    }
    throw new Error('[ExchangeFlow] EXCHANGE_DATE_SHIFT_DAYS is empty');
}

/** Tìm chuyến mới cho phần cần đổi; trả null khi dừng vì đúng lỗi kỳ vọng (negative hạng không được đổi) */
async function searchByPnrStep(
    apis: ExchangeFlowApis,
    booking: RetrievedBooking,
    options: ExchangeFlowOptions,
): Promise<ExchangeSelection | null> {
    const { pnrNumber } = booking.request;
    // subStep chỉ để gắn PNR vào hàng log ('7 flight search by pnr ABC123')
    return apis.recorder.subStep(pnrNumber, 1, async () => {
        const target = exchangeTargetOf(pnrNumber, booking.request.airline, booking.data, options.scope, options.blockedClassOnly);
        const offer = await searchOfferByPnr(apis, booking, target, options);
        return offer ? { booking, target, offer } : null;
    });
}

/**
 * Tính giá đổi vé: gửi segment cũ, segment mới và pricingKey rỗng; nhận giá đổi và pricingKey.
 * Có `expected` thì chỉ kiểm lỗi kỳ vọng và trả null để dừng flow.
 */
async function pricingStep(
    { exchangePricingApi, recorder }: ExchangeFlowApis,
    selection: ExchangeSelection,
    expected?: ExpectedResponse,
): Promise<PricedExchange | null> {
    const { service, validator } = exchangePricingApi;
    const { booking, target, offer } = selection;
    const { pnrNumber } = booking.request;
    return recorder.subStep(pnrNumber, 1, async () => {
        const request = buildPricingExchangeRequest(booking.request, target, offer);
        const res = await recorder.call(
            () => service.pricingExchange(request),
            {
                input: () => exchangeInput(target, offer),
                ...(expected && { expected: { status: expected.status, code: expected.code, data: expected.data } }),
            },
        );
        recorder.addOutput(() => exchangePricingOutput(res.data));
        if (expected) {
            validator.validateExpectedError(res, expected, `${bookingTag(pnrNumber)} exchange pricing`);
            return null;
        }
        const data = validator.validateAll(res, pnrNumber);
        validator.validateTravelersMatchBooking(pnrNumber, booking.data, data);
        // Đổi một phần chuyến nối: giá trong booking là của cả hành trình, chưa có công thức chia giá cho 1 segment
        if (!target.isPartial) validator.validatePricesMatchSources(pnrNumber, offer, data);
        return { ...selection, request, data, pricingKey: validator.selectPricingKey(pnrNumber, data) };
    });
}

/** Đổi vé báo lỗi: chờ rồi Retrieve lại PNR, booking phải giữ nguyên như trước khi đổi */
async function retrieveAfterFailureStep(
    { exchangeApi, retrieveApi, recorder }: ExchangeFlowApis,
    booking: RetrievedBooking,
    res: ApiResponse<EX_MODELS.ExchangeIssueBookingResponse>,
): Promise<void> {
    const { pnrNumber } = booking.request;
    await recorder.subStep(pnrNumber, 1, async () => {
        await new Promise((resolve) => setTimeout(resolve, EXCHANGE_SETTLE_MS));
        const after = await recorder.call(() => retrieveApi.service.retrieve(booking.request));
        if (after.data) recorder.addOutput(() => [bookingText(after.data)]);
        exchangeApi.validator.validateUnchangedAfterFailure(
            pnrNumber,
            res,
            booking.data,
            retrieveApi.validator.validateAll(after),
        );
    });
}

/**
 * Đổi vé thật: gửi lại request tính giá với pricingKey nhận được, trả booking trước và sau khi đổi.
 * API báo lỗi thì gọi `onFailed` với response trước khi các assert throw, để flow Retrieve lại booking ở bước sau.
 */
async function exchangeStep(
    { exchangeApi, recorder }: ExchangeFlowApis,
    priced: PricedExchange,
    onFailed: (res: ApiResponse<EX_MODELS.ExchangeIssueBookingResponse>) => void,
): Promise<ExchangedBooking> {
    const { service, validator } = exchangeApi;
    const { booking, target, offer, data: pricing, pricingKey } = priced;
    const { pnrNumber } = booking.request;
    return recorder.subStep(pnrNumber, 1, async () => {
        const request = { ...priced.request, pricingKey };
        const res = await recorder.call(() => service.exchange(request));
        recorder.addOutput(() => exchangedOutput(res.data));
        if (res.result !== 'Succeeded') onFailed(res);

        const data = validator.validateAll(res);
        validator.validateOldBookingMatchesRetrieve(pnrNumber, booking.data, data);
        validator.validateNewBooking(pnrNumber, booking.data, { from: target.flightKey, to: offer.flightKey }, data);
        validator.validateBookingPrices(pnrNumber, pricing, data);
        return { booking, request, data, traceId: res.traceId, pricing };
    });
}

/** Retrieve lại PNR đã đổi vé: hệ thống phải lưu đúng booking mới (newBooking) mà bước đổi vé trả về */
async function retrieveAfterExchangeStep(
    { retrieveApi, recorder }: ExchangeFlowApis,
    { booking, data: { newBooking }, pricing }: ExchangedBooking,
): Promise<void> {
    if (!newBooking) throw new Error('[ExchangeFlow] Exchange returned no newBooking to retrieve');
    const { service, validator } = retrieveApi;
    const request = { ...booking.request, pnrNumber: newBooking.pnrNumber ?? booking.request.pnrNumber };
    await recorder.subStep(request.pnrNumber, 1, async () => {
        const res = await recorder.call(() => service.retrieve(request));
        if (res.data) recorder.addOutput(() => [bookingText(res.data)]);

        const data = validator.validateAllExchanged(res);
        validator.validateMatchesRequest(request, data);
        validator.validateExchanged(request, booking.data, newBooking, data, pricing);
    });
}

/** Đổi vé, kiểm webhook kế toán, rồi Retrieve lại PNR. Đổi vé báo lỗi thì vẫn Retrieve để kiểm booking còn giữ nguyên, sau đó throw lỗi đổi vé */
async function exchangeAndRetrieve(
    apis: ExchangeFlowApis,
    priced: PricedExchange,
    firstStep: number,
): Promise<ExchangedBooking> {
    const { recorder } = apis;
    const retrieveTitle = `${firstStep + 2}. Retrieve booking`;
    const failed: { res?: ApiResponse<EX_MODELS.ExchangeIssueBookingResponse> } = {};
    let exchanged: ExchangedBooking;
    try {
        exchanged = await recorder.step(`${firstStep}. Exchange booking`, () =>
            exchangeStep(apis, priced, (res) => { failed.res = res; }),
        );
    } catch (exchangeError) {
        const { res } = failed;
        if (res) {
            // Lỗi của bước Retrieve đã được recorder ghi vào log; test vẫn phải fail vì lỗi đổi vé
            await recorder.step(retrieveTitle, () => retrieveAfterFailureStep(apis, priced.booking, res)).catch(() => undefined);
        }
        throw exchangeError;
    }
    const { pnrNumber } = priced.booking.request;
    await accountingLogStep(apis.kibanaLogApi, recorder, `${firstStep + 1}. Kibana logs`, pnrNumber, exchanged.traceId, exchanged.data, exchanged.pricing);
    await recorder.step(retrieveTitle, () => retrieveAfterExchangeStep(apis, exchanged));
    return exchanged;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Đổi vé phần cuối của booking: cả itinerary cuối với ITINERARY_EXCHANGE_AIRLINES (VJ), segment cuối với hãng khác (retrieved = kết quả runBookingFlow với issueTicket = true, booking chưa có vé đã bị chặn ở Retrieve):
 * tìm chuyến mới theo PNR, tính giá lấy pricingKey, rồi đổi vé thật với pricingKey đó,
 * cuối cùng Retrieve lại PNR để kiểm booking mới đã được lưu đúng (đổi vé báo lỗi thì kiểm booking còn giữ nguyên, rồi fail vì lỗi đổi vé).
 * Ngay sau đổi vé kiểm webhook kế toán trên Kibana, chỉ khi đổi vé trả response hợp lệ.
 * Booking flow tạo nhiều PNR thì chỉ đổi PNR cuối, các PNR khác giữ nguyên.
 * Chạy sau runBookingFlow trong cùng test, dùng chung recorder và adapter log của booking flow.
 * firstStep: số thứ tự của bước đầu, để tiếp nối đánh số của flow trước (booking flow có 6 bước).
 * options: hạng chuyến mới (nâng / hạ hạng), negative case (phạm vi sai, hạng không được đổi, lỗi kỳ vọng ở
 * Exchange pricing hoặc Flight search by PNR); dừng vì lỗi kỳ vọng thì trả null.
 */
export async function runExchangeFlow(
    apis: ExchangeFlowApis,
    retrieved: RetrievedBooking[],
    firstStep = 1,
    options: ExchangeFlowOptions = {},
): Promise<ExchangedBooking | null> {
    const { recorder } = apis;
    const booking = retrieved[retrieved.length - 1];
    if (!booking) throw new Error('[ExchangeFlow] No retrieved booking to exchange');

    const selection = await recorder.step(`${firstStep}. Flight search by PNR`, () => searchByPnrStep(apis, booking, options));
    if (!selection) return null;
    const priced = await recorder.step(`${firstStep + 1}. Exchange pricing`, () => pricingStep(apis, selection, options.expectedError));
    if (!priced) return null;
    return exchangeAndRetrieve(apis, priced, firstStep + 2);
}
