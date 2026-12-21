import type { ApiRecorder } from '../core/api-recorder';
import type { ApiResponse, RegisterCreatedId } from '../core/types';
import type { FlightContext } from '../core/flight-context';
import type { FlightService } from '../services/flight.service';
import type { BookingService } from '../services/booking.service';
import type { FlightSearchValidator } from '../validators/flight-search.validator';
import type { SeatOfferValidator } from '../validators/seat-offer.validator';
import type { AncillaryOfferValidator } from '../validators/ancillary-offer.validator';
import type { ConfirmPriceValidator } from '../validators/confirm-price.validator';
import type { BookingCreateValidator } from '../validators/booking-create.validator';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type { SelectionCriteria } from '../models/flight-search.model';
import { createBookingLogAdapter, type BookingLogAdapter } from './booking-log.adapter';
import { retrieveStep, type RetrievedBooking } from './retrieve.step';
import { buildFlightSearchRequest, futureDate } from '../data/flight-search.data';
import {
    Leg,
    LEG_LABEL,
    MC_LEG_COUNT_BY_AIRLINE,
    requiredSeatTypes,
    TRIP_INDEX,
    type BookingScenario,
    type BookingType,
    type TemplateVars,
} from '../data/booking.data';
import { DATE_SHIFT_DAYS, MAX_ATTEMPTS, MAX_OFFER_CANDIDATES, RETRYABLE_ERRORS } from '../data/booking-retry.data';
import { hasFeatureRestrictions, requiredFeaturesOf, supportsFeatures } from '../data/flight-feature.data';
import {
    buildAncillaryOfferRequest,
    buildConfirmPriceRequest,
    buildFlightOrderRequest,
    buildSeatOfferRequest,
    offerKeyOf,
    type FareFilter,
    type TripCandidate,
} from '../utils/flight.utils';
import {
    ancillaryVars,
    attachAddOns,
    buildContact,
    maxVarIndex,
    missingAncillaries,
    purchasedAncillaries,
    seatVars,
    stopsAtExpectedError,
    travelersForTrips,
} from '../utils/booking-flow.utils';
import {
    ancillariesOutput,
    confirmOutput,
    createdOutput,
    offerText,
    searchInput,
    seatsOutput,
    selectedOffersOutput,
} from '../utils/step-log.util';
import { dateShiftOf, retryDecisionOf, type LegRef } from '../utils/booking-retry.util';
import type { DataRetryCode } from '../models/enums';

type ApiFeature<S, V> = { service: S; validator: V };

/**
 * Các fixture flow cần dùng. Khai báo tại đây từ service / validator (layer dưới),
 * không import ngược từ fixtures/; fixture trong api.fixture khớp kiểu này theo cấu trúc.
 */
export interface BookingFlowApis {
    flightApi: ApiFeature<FlightService, FlightSearchValidator>;
    flightContext: FlightContext;
    seatApi: ApiFeature<FlightService, SeatOfferValidator>;
    ancillaryApi: ApiFeature<FlightService, AncillaryOfferValidator>;
    confirmApi: ApiFeature<FlightService, ConfirmPriceValidator>;
    bookingApi: ApiFeature<BookingService, BookingCreateValidator>;
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
    /** Đăng ký PNR đã tạo, fixture huỷ ở teardown */
    registerCreatedId: RegisterCreatedId;
}

/* ------------------------------------------------------------------ */
/* Tuyến bay theo loại booking                                         */
/* ------------------------------------------------------------------ */

const DEPARTURE_DAYS = 15;

/** Một chặng của tuyến: ngày bay = futureDate(days + offset dời ngày của lượt) */
interface RouteLeg {
    tripIndex: number;
    id: string;
    originLocationCode: string;
    destinationLocationCode: string;
    days: number;
}

/** Điều chỉnh tuyến bay và tripType theo cách API của bạn nhận từng loại booking */
const searchRouteOf = (bookingType: BookingType): { tripType: string; legs: Omit<RouteLeg, 'tripIndex'>[] } => {
    switch (bookingType) {
        case 'OW':
            return {
                tripType: 'ONE_WAY',
                legs: [{ id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', days: DEPARTURE_DAYS }],
            };
        case 'RT':
        case 'MP_RT':
            return {
                tripType: 'RETURN',
                legs: [
                    { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', days: DEPARTURE_DAYS },
                    { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'SGN', days: DEPARTURE_DAYS + 5 },
                ],
            };
        case 'MC':
            return {
                tripType: 'MULTI_CITY',
                legs: [
                    { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', days: DEPARTURE_DAYS },
                    { id: '2', originLocationCode: 'SGN', destinationLocationCode: 'DAD', days: DEPARTURE_DAYS + 1 },
                    { id: '3', originLocationCode: 'DAD', destinationLocationCode: 'HAN', days: DEPARTURE_DAYS + 2 },
                ],
            };
    }
};

/** Tuyến của scenario (scenario.route thay điểm đi / đến mặc định): số chặng MC theo hãng, tripIndex bắt đầu từ 1 theo thứ tự */
const routeOf = (scenario: BookingScenario): { tripType: string; legs: RouteLeg[] } => {
    const bookingType = scenario.bookingType ?? 'OW';
    const route = searchRouteOf(bookingType);
    const legCount =
        bookingType === 'MC' ? MC_LEG_COUNT_BY_AIRLINE[scenario.airlines[0]] ?? route.legs.length : route.legs.length;
    return {
        tripType: route.tripType,
        legs: route.legs.slice(0, legCount).map((leg, i) => ({ ...leg, ...scenario.route?.[i], tripIndex: i + 1 })),
    };
};

/**
 * Tiêu chí chọn offer theo tripIndex gốc: MP_RT mỗi chặng một hãng; OW/RT chỉ lọc hãng ở chặng 1 (như trước).
 * Scenario có provider (1G): mọi chặng chỉ lọc theo provider (và isNdc nếu scenario khai báo); airlines của request là mã nhóm 'INTL', không phải hãng của offer.
 * Provider có bảng feature (1G) và scenario có add-on: chỉ giữ offer của hãng + NDC hỗ trợ ghế / dịch vụ cần (specs/flows/booking.md mục 3).
 * Scenario có provider bỏ các hãng đã loại do EMPTY_ANCILLARIES ở lượt trước (mục 10.3).
 */
const criteriaOf = (scenario: BookingScenario, tripIndex: number, state: RetryState): SelectionCriteria => {
    const provider = scenario.provider;
    if (provider) {
        const features = hasFeatureRestrictions(provider) ? requiredFeaturesOf(scenario) : [];
        return {
            provider,
            isNdc: scenario.isNdc,
            ...(state.excludeAirlines.size > 0 && { excludeAirlines: state.excludeAirlines }),
            ...(features.length && {
                features,
                supportsFeatures: (airline: string, isNdc: boolean) => supportsFeatures(provider, airline, isNdc, features),
            }),
        };
    }
    return scenario.airlines?.[tripIndex - 1] ? { airline: scenario.airlines[tripIndex - 1] } : {};
};

/* ------------------------------------------------------------------ */
/* Trạng thái giữa các lượt (specs/flows/booking.md mục 10)                   */
/* ------------------------------------------------------------------ */

/** Biến của flow giữ qua các lượt trong một test (không lưu ở module hay file) */
interface RetryState {
    /** Lượt đang chạy, từ 1 */
    attempt: number;
    maxAttempts: number;
    /** Chặng còn cần đặt (tripIndex gốc); đặt được một phần thì lượt sau chỉ còn chặng lỗi */
    pending: number[];
    /** Mức dời ngày: offset = DATE_SHIFT_DAYS[dateLevel] */
    dateLevel: number;
    /** Khoá chuyến đã thất bại (offerFlightKey), không chọn lại */
    exclude: Set<string>;
    /** Hãng (selectedValidatingAirlineCode) đã loại do EMPTY_ANCILLARIES, chỉ dùng cho scenario có provider */
    excludeAirlines: Set<string>;
    /** Số ngày (futureDate) của chặng đã đặt được, để chặng đặt lại giữ đúng thứ tự ngày */
    bookedDays: Map<number, number>;
    /** Offset ngày đã thử, cho message hết lượt */
    triedShifts: number[];
}

/** Lý do chạy lượt mới, trả về từ bước gặp lỗi */
interface RetrySignal {
    retry: true;
    /** Mã retry cho log: mã lỗi API giữ nguyên, thiếu dữ liệu dùng DATA_RETRY_CODES */
    codes: string[];
    /** Chặng gây retry (D, R, F1...); rỗng khi không xác định riêng chặng */
    legs: string[];
    /** Offset ngày của lượt vừa chạy */
    shift: number;
    /** true: lượt sau dời ngày (thiếu dữ liệu); false: giữ ngày */
    shiftDate: boolean;
    /** Khoá chuyến cần loại ở lượt sau */
    exclude?: string[];
    /** Hãng cần loại ở mọi lượt sau (scenario có provider) */
    excludeAirlines?: string[];
}

const isRetry = (v: unknown): v is RetrySignal => typeof v === 'object' && v !== null && (v as RetrySignal).retry === true;

const isLastAttempt = (state: RetryState): boolean => state.attempt >= state.maxAttempts;

const shiftOf = (state: RetryState): number => dateShiftOf(state.dateLevel + 1, DATE_SHIFT_DAYS);

/** Ghi chú hết lượt cho message (tiếng Anh) */
const attemptsNote = (state: RetryState): string =>
    state.maxAttempts > 1
        ? `after ${state.attempt} attempts (dates: ${state.triedShifts.map((s) => `+${s}`).join(', ')})`
        : '';

/* ------------------------------------------------------------------ */
/* Dữ liệu của một lượt                                                */
/* ------------------------------------------------------------------ */

interface FlowContext {
    scenario: BookingScenario;
    apis: BookingFlowApis;
    state: RetryState;
    /** Biến lấy từ response Seat/Ancillary của lượt này, dùng cho resolve data ở ConfirmPrice */
    vars: TemplateVars;
    /** Chặng của request Search lượt này (ngày đã dời), giữ tripIndex gốc */
    legs: (LegRef & { days: number })[];
    /** Ứng viên theo tripIndex, phần tử đầu là chuyến đang chọn */
    candidates: Map<number, TripCandidate[]>;
    /** tripType của request Search lượt này, để so với Confirm price */
    tripType: string;
    caseIndex?: number;
    /** true: Create booking xuất vé luôn; false: booking HOLD */
    issueTicket: boolean;
    /** Adapter log: nhận response Create booking để in PNR / order */
    log: BookingLogAdapter;
}

const labelOfTrip = (scenario: BookingScenario, tripIndex: number): string => {
    const leg = legsOfScenario(scenario).find((l) => l.tripIndex === tripIndex);
    return leg ? leg.leg : `trip ${tripIndex}`;
};

/** Chặng (D/R/F1...) của scenario theo loại booking */
const legsOfScenario = (scenario: BookingScenario): { leg: Leg; tripIndex: number }[] => {
    const names: Leg[] =
        scenario.bookingType === 'MC' ? ['F1', 'F2', 'F3'] : scenario.bookingType === 'OW' || !scenario.bookingType ? ['D'] : ['D', 'R'];
    return names.map((leg) => ({ leg, tripIndex: TRIP_INDEX[leg] }));
};

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Quy ước: bước trả null/false khi flow dừng vì đã gặp đúng lỗi mong đợi */
/* (expectedStatus khác 200). Không throw để step không bị đánh dấu fail. */
/* Bước trả RetrySignal khi thiếu dữ liệu / lỗi có trong RETRYABLE_ERRORS */
/* và còn lượt; lượt cuối thì assert cứng như trước.                     */
/* ------------------------------------------------------------------ */

const stopsAt = (
    scenario: BookingScenario,
    step: string,
    res: Parameters<typeof stopsAtExpectedError>[1],
): boolean => stopsAtExpectedError(step, res, scenario.expectedStatus);

/** Request Search của lượt: chặng còn cần đặt, ngày dời theo lượt, không vượt ngày của chặng đã đặt */
function buildSearchRequestOf(scenario: BookingScenario, state: RetryState) {
    const route = routeOf(scenario);
    const shift = shiftOf(state);
    const partial = state.pending.length < route.legs.length;

    const legs = route.legs
        .filter((leg) => state.pending.includes(leg.tripIndex))
        .map((leg) => {
            // Chặng đặt lại phải nằm giữa ngày của các chặng đã đặt trước và sau nó
            const before = [...state.bookedDays].filter(([t]) => t < leg.tripIndex).map(([, d]) => d);
            const after = [...state.bookedDays].filter(([t]) => t > leg.tripIndex).map(([, d]) => d);
            let days = leg.days + shift;
            if (after.length > 0) days = Math.min(days, ...after);
            if (before.length > 0) days = Math.max(days, ...before);
            return {
                tripIndex: leg.tripIndex,
                id: leg.id,
                originLocationCode: leg.originLocationCode,
                destinationLocationCode: leg.destinationLocationCode,
                departureDate: futureDate(days),
                days,
            };
        });

    const tripType = partial && legs.length === 1 ? 'ONE_WAY' : route.tripType;
    const airlines = partial
        ? [...new Set(legs.map((l) => scenario.airlines[l.tripIndex - 1] ?? scenario.airlines[0]))]
        : scenario.airlines;

    const request = buildFlightSearchRequest({
        tripType,
        originDestinations: legs.map(({ id, originLocationCode, destinationLocationCode, departureDate }) => ({
            id,
            originLocationCode,
            destinationLocationCode,
            departureDate,
        })),
        travelerCount: { adult: scenario.adult, child: scenario.child, infant: scenario.infant },
        airlines,
    });
    return { request, legs, shift };
}

async function searchStep(scenario: BookingScenario, apis: BookingFlowApis, state: RetryState, acceptFare?: FareFilter) {
    const { flightApi, flightContext, recorder } = apis;

    const { request: searchReq, legs, shift } = buildSearchRequestOf(scenario, state);
    state.triedShifts.push(shift);

    // Scenario kỳ vọng lỗi: khai báo kỳ vọng cho recorder để log in dòng expect / actual
    const expected = scenario.expectedResponse;
    const searchRes = await recorder.call(
        () => flightApi.service.search(searchReq),
        {
            input: () => searchInput(searchReq, scenario),
            ...(expected && { expected: { status: expected.status, code: expected.code, data: expected.data } }),
        },
    );

    // Scenario kỳ vọng lỗi ở Search: kiểm lỗi rồi dừng luồng, dù pass hay fail
    if (scenario.expectedResponse) {
        flightApi.validator.validateExpectedError(searchRes, scenario.expectedResponse, 'Search');
        return null;
    }
    if (stopsAt(scenario, 'search', searchRes)) return null;

    const tripIndexes = legs.map((l) => l.tripIndex);
    const criteria = tripIndexes.map((t) => criteriaOf(scenario, t, state));
    const noData = (missing: string[] = []): RetrySignal => {
        recorder.markLastCallRetried();
        return { retry: true, codes: ['NO_OFFER' satisfies DataRetryCode], legs: missing, shift, shiftDate: true };
    };

    // Không có offer nào: thiếu dữ liệu, chưa phải lượt cuối thì dời ngày;
    // lượt cuối của flow có retry thì fail với message liệt kê các lượt (flow không retry giữ lỗi "data is empty" như cũ)
    if (flightApi.validator.hasNoOffers(searchRes)) {
        if (!isLastAttempt(state)) return noData();
        if (state.maxAttempts > 1) {
            flightApi.validator.validateHasCandidates(searchReq, legs.map(() => []), criteria, attemptsNote(state));
        }
    }

    const offers = flightApi.validator.validateAll(searchRes);
    flightApi.validator.validateOffersMatchRequest(searchReq, offers);

    const lists = flightApi.validator.selectCandidates(searchReq, offers, {
        criteriaPerTrip: criteria,
        tripIndexes,
        exclude: state.exclude,
        acceptFare,
        max: MAX_OFFER_CANDIDATES,
    });
    if (lists.some((l) => l.length === 0)) {
        if (!isLastAttempt(state)) {
            const missing = lists
                .map((l, i) => (l.length === 0 ? labelOfTrip(scenario, tripIndexes[i]) : ''))
                .filter(Boolean);
            return noData(missing);
        }
        flightApi.validator.validateHasCandidates(
            searchReq,
            lists,
            criteria,
            [acceptFare ? 'with an accepted fare option' : '', attemptsNote(state)].filter(Boolean).join(' '),
        );
    }

    const candidates = new Map(lists.map((l, i) => [tripIndexes[i], l]));
    recorder.addOutput(() =>
        selectedOffersOutput(lists.map((l, i) => ({ leg: labelOfTrip(scenario, tripIndexes[i]), trip: l[0] }))),
    );
    // Chỉ kiểm schema của offer đã chọn, không duyệt cả danh sách
    lists.forEach((l) => flightApi.validator.validateSelectedOfferSchema(l[0]));
    flightApi.validator.storeTrips(lists.map((l) => l[0]), flightContext);
    // Công thức giá của fareOption đã chọn (specs/price-match.md mục 4.1); offer gộp nhiều chặng chỉ kiểm một lần
    const checked = new Set<string>();
    for (const first of lists.map((l) => l[0])) {
        if (checked.has(offerKeyOf(first))) continue;
        checked.add(offerKeyOf(first));
        flightApi.validator.validateSelectedFareOption(first);
    }
    return { legs, candidates, tripType: searchReq.tripType };
}

/* ------------------------------------------------------------------ */
/* Offer gộp nhiều chặng (9G multi city, offer gộp khứ hồi)            */
/* Seat / Ancillary chỉ cần flightOfferId: một lần gọi trả dữ liệu của */
/* mọi chặng trong offer, mỗi ghế / dịch vụ mang itineraryId của chặng. */
/* ------------------------------------------------------------------ */

/** Offer đang chọn của chặng cũng là offer đang chọn của chặng khác */
const isSharedOffer = (candidates: Map<number, TripCandidate[]>, tripIndex: number): boolean => {
    const offer = candidates.get(tripIndex)?.[0];
    return !!offer && [...candidates].some(([t, l]) => t !== tripIndex && !!l[0] && offerKeyOf(l[0]) === offerKeyOf(offer));
};

/** itineraryId của chặng trong offer gộp nhiều chặng (lấy từ Search); offer riêng từng chặng thì undefined (không lọc) */
const sharedItineraryOf = (candidates: Map<number, TripCandidate[]>, tripIndex: number): string | undefined =>
    isSharedOffer(candidates, tripIndex) ? candidates.get(tripIndex)?.[0]?.itineraryId : undefined;

/** Nhóm các chặng theo offer đang chọn, giữ thứ tự chặng: mỗi nhóm gọi Seat / Ancillary một lần */
const groupByOffer = <T extends { tripIndex: number }>(legs: T[], candidates: Map<number, TripCandidate[]>): T[][] => {
    const groups = new Map<string, T[]>();
    for (const leg of legs) {
        const offer = candidates.get(leg.tripIndex)?.[0];
        const key = offer ? offerKeyOf(offer) : `trip ${leg.tripIndex}`;
        groups.set(key, [...(groups.get(key) ?? []), leg]);
    }
    return [...groups.values()];
};

async function seatStep({ scenario, apis, vars, candidates, caseIndex, state }: FlowContext): Promise<boolean | RetrySignal> {
    const { flightApi, flightContext, seatApi, recorder } = apis;

    // Chặng có chọn ghế và còn cần đặt, nhóm theo offer (offer gộp nhiều chặng chỉ gọi một lần)
    // seatTypes: loại ghế bắt buộc theo vị trí (IIF cho người lớn có em bé đi kèm ở VN, 9G)
    const legs = (Object.entries(TRIP_INDEX) as [Leg, number][])
        .map(([leg, tripIndex]) => ({
            leg,
            tripIndex,
            seatCount: maxVarIndex(scenario.seatOfferRequests, `rowNumber${leg}`),
            seatTypes: requiredSeatTypes(scenario, leg),
        }))
        .filter(({ seatCount, tripIndex }) => seatCount > 0 && state.pending.includes(tripIndex));
    const groups = groupByOffer(legs, candidates);

    for (const group of groups) {
        const { leg: firstLeg, tripIndex } = group[0];
        const list = candidates.get(tripIndex);
        if (!list) {
            throw new Error(`[BookingFlow] Scenario needs seats for leg ${firstLeg} but search has no trip ${tripIndex}`);
        }
        const groupLegs = group.map((l) => l.leg);

        // Nhiều lần gọi: mỗi lần một bước con ('2.1 Seat offers D'); offer gộp: '2 seat offers F1+F2'
        const result = await recorder.subStep(groupLegs.join('+'), groups.length, async (): Promise<boolean | RetrySignal> => {
            // Offer dùng chung với chặng khác (offer gộp): không đổi riêng chặng này
            const tries = isSharedOffer(candidates, tripIndex) ? list.slice(0, 1) : list;

            for (const [k, candidate] of tries.entries()) {
                if (k > 0) {
                    flightApi.validator.validateSelectedOfferSchema(candidate);
                    flightApi.validator.storeTrips([candidate], flightContext);
                    // Đổi ứng viên: kiểm công thức giá của fareOption mới (specs/price-match.md mục 4.1)
                    flightApi.validator.validateSelectedFareOption(candidate);
                }
                const trip = flightContext.get(tripIndex);

                const seatRes = await recorder.call(() => flightApi.service.seat(buildSeatOfferRequest(trip)), {
                    // Chỉ in khi đổi ứng viên: chuyến đầu tiên đã có ở dòng out của Search
                    input: k > 0 ? () => [`${groupLegs.join('+')}: ${offerText(candidate)}`] : undefined,
                });
                if (stopsAt(scenario, 'seat offers', seatRes)) return false;

                const lastTry = k === tries.length - 1;
                const canRetry = !(lastTry && isLastAttempt(state));
                /** Chuyến này không dùng được: loại, thử ứng viên tiếp theo; hết ứng viên thì lượt sau dời ngày */
                const skipFlight = (code: DataRetryCode, failedLegs: Leg[]): RetrySignal | undefined => {
                    state.exclude.add(candidate.flightKey);
                    recorder.markLastCallRetried();
                    return lastTry
                        ? { retry: true, codes: [code], legs: failedLegs, shift: shiftOf(state), shiftDate: true }
                        : undefined;
                };

                // Sơ đồ ghế rỗng (Q13): thiếu dữ liệu; lượt cuối thì validateAll fail như cũ
                if (canRetry && seatApi.validator.hasEmptySeatMap(seatRes)) {
                    const signal = skipFlight('EMPTY_SEAT_MAP', groupLegs);
                    if (signal) return signal;
                    continue;
                }

                const seatData = seatApi.validator.validateAll(seatRes);
                // Offer gộp: đếm ghế riêng từng chặng (theo itineraryId)
                const short = group.filter(
                    (l) => !seatApi.validator.hasEnoughSeats(seatData, l.seatCount, sharedItineraryOf(candidates, l.tripIndex)),
                );
                if (canRetry && short.length > 0) {
                    const signal = skipFlight('NOT_ENOUGH_SEATS', short.map((l) => l.leg));
                    if (signal) return signal;
                    continue;
                }
                // Đủ ghế nhưng thiếu ghế IIF cho người lớn có em bé đi kèm
                const noInfantSeat = group.filter(
                    (l) =>
                        !seatApi.validator.hasEnoughSeats(
                            seatData,
                            l.seatCount,
                            sharedItineraryOf(candidates, l.tripIndex),
                            l.seatTypes,
                        ),
                );
                if (canRetry && noInfantSeat.length > 0) {
                    const signal = skipFlight('NO_INFANT_SEAT', noInfantSeat.map((l) => l.leg));
                    if (signal) return signal;
                    continue;
                }

                for (const { leg, tripIndex: legTrip, seatCount, seatTypes } of group) {
                    const seats = seatApi.validator.selectAndStore(seatData, flightContext, {
                        tripIndex: legTrip,
                        seatCount,
                        seatStart: caseIndex !== undefined ? caseIndex * seatCount : undefined,
                        legLabel: `${LEG_LABEL[leg]}${lastTry && k > 0 ? ` ${attemptsNote(state)}` : ''}`,
                        itineraryId: sharedItineraryOf(candidates, legTrip),
                        seatTypes,
                    });
                    recorder.addOutput(() => seatsOutput(scenario, leg, seats));
                    Object.assign(vars, seatVars(seatData.seatSessionKey!, seats, leg));
                }
                // Chuyến đã đổi: đưa lên đầu để bước sau và kiểm số hiệu chuyến dùng đúng chuyến
                candidates.set(tripIndex, [candidate, ...list.filter((c) => c !== candidate)]);
                return true;
            }
            return true;
        });
        if (result !== true) return result;
    }
    return true;
}

/**
 * Trả false nếu flow phải dừng. ancillaryOffers rỗng (còn lượt) thì trả RetrySignal EMPTY_ANCILLARIES:
 * loại chuyến của lần gọi, lượt sau Search lại giữ ngày như CHANGE_OFFER (specs/flows/booking.md mục 6, 10.3)
 */
async function ancillaryStep({ scenario, apis, vars, state, candidates }: FlowContext): Promise<boolean | RetrySignal> {
    const { flightApi, flightContext, ancillaryApi, recorder } = apis;

    // Số lần gọi Ancillary Offer của từng chặng còn cần đặt (mỗi món một lần gọi, mỗi lần một sessionKey)
    const legs = (Object.entries(TRIP_INDEX) as [Leg, number][])
        .map(([leg, tripIndex]) => ({ leg, tripIndex, ancillaryCalls: maxVarIndex(scenario.ancillaryOfferRequests, `ancillarySessionKey${leg}`) }))
        .filter(({ ancillaryCalls, tripIndex }) => ancillaryCalls > 0 && state.pending.includes(tripIndex));
    // Offer gộp nhiều chặng: một lần gọi dùng cho mọi chặng của offer, số lần gọi = số lớn nhất trong nhóm
    const groups = groupByOffer(legs, candidates).map((group) => ({
        group,
        calls: Math.max(...group.map((l) => l.ancillaryCalls)),
        legLabel: group.map((l) => l.leg).join('+'),
    }));
    // Tổng số lần gọi của bước: 1 thì không đánh số bước con
    const totalCalls = groups.reduce((n, g) => n + g.calls, 0);

    for (const { group, calls, legLabel } of groups) {
        const trip = flightContext.get(group[0].tripIndex);

        for (let k = 1; k <= calls; k++) {
            // Mỗi lần gọi một bước con: '3.1 Ancillary offers D', gọi nhiều lần thì 'D #2', offer gộp 'F1+F2'
            const label = calls > 1 ? `${legLabel} #${k}` : legLabel;
            const ok = await recorder.subStep(label, totalCalls, async (): Promise<boolean | RetrySignal> => {
                const ancReq = buildAncillaryOfferRequest(trip);
                const ancRes = await recorder.call(() => flightApi.service.ancillaries(ancReq));
                if (stopsAt(scenario, 'ancillary offers', ancRes)) return false;

                // Không có dịch vụ nào: thiếu dữ liệu theo hãng. Scenario có provider loại cả hãng, scenario theo hãng (hãng cố định)
                // loại chuyến; lượt cuối thì validateAll fail như cũ
                if (!isLastAttempt(state) && ancillaryApi.validator.hasEmptyAncillaries(ancRes)) {
                    recorder.markLastCallRetried();
                    const selected = group.map((l) => candidates.get(l.tripIndex)?.[0]);
                    return {
                        retry: true,
                        codes: ['EMPTY_ANCILLARIES' satisfies DataRetryCode],
                        legs: group.map((l) => l.leg),
                        shift: shiftOf(state),
                        shiftDate: false,
                        ...(scenario.provider
                            ? { excludeAirlines: selected.map((c) => c?.airline ?? '').filter(Boolean) }
                            : { exclude: selected.map((c) => c?.flightKey ?? '').filter(Boolean) }),
                    };
                }

                const ancData = ancillaryApi.validator.validateAll(ancRes);
                const missing: string[] = [];

                for (const { leg, tripIndex, ancillaryCalls } of group) {
                    if (k > ancillaryCalls) continue;
                    vars[`ancillarySessionKey${leg}${k}`] = ancData.ancillarySessionKey!;
                    if (k > 1) continue;

                    // Lần gọi đầu: lưu tất cả offer của chặng (offer gộp: chỉ dịch vụ có itineraryId của chặng)
                    const itineraryId = sharedItineraryOf(candidates, tripIndex);
                    vars[`ancillaryItineraryId${leg}`] = itineraryId ?? '1';
                    const selection = ancillaryApi.validator.selectAndStore(ancData, flightContext, {
                        tripIndex,
                        all: true,
                        filter: { itineraryId },
                    });
                    Object.assign(vars, ancillaryVars(selection, leg));
                    missing.push(...missingAncillaries(scenario.ancillaryOfferRequests, vars, leg));
                }
                // Chuyến không bán dịch vụ scenario cần: skip test, không đợi resolveTemplate báo thiếu biến
                ancillaryApi.validator.skipIfMissingAncillaries(missing);
                recorder.addOutput(() => group.flatMap(({ leg }) => ancillariesOutput(scenario, leg, k, vars, ancData)));
                // Chỉ kiểm schema của dịch vụ scenario mua, không duyệt cả danh sách
                for (const { leg } of group) {
                    const offers = purchasedAncillaries(scenario, leg, k, vars, ancData).flatMap(({ offer }) => offer ?? []);
                    ancillaryApi.validator.validateSelectedSchema(leg, offers);
                }
                return true;
            });
            if (ok !== true) return ok;
        }
    }
    return true;
}

/** Lỗi của bước có trong RETRYABLE_ERRORS và còn lượt: trả RetrySignal, đánh dấu lần gọi RETRIED */
function retrySignalOf(
    step: string,
    res: ApiResponse<unknown>,
    { apis, state, candidates, scenario }: FlowContext,
    failedTrips: number[],
): RetrySignal | null {
    if (isLastAttempt(state)) return null;
    const decision = retryDecisionOf(step, res, RETRYABLE_ERRORS);
    if (!decision) return null;

    apis.recorder.markLastCallRetried();
    const change = decision.action === 'CHANGE_OFFER';
    return {
        retry: true,
        codes: decision.codes,
        legs: failedTrips.map((t) => labelOfTrip(scenario, t)),
        shift: shiftOf(state),
        shiftDate: false,
        exclude: change ? failedTrips.map((t) => candidates.get(t)?.[0]?.flightKey ?? '').filter(Boolean) : [],
    };
}

/** Chuyến đã chọn của lượt này, theo thứ tự gửi Confirm price (flightContext.all()) */
const selectedTripsOf = ({ apis, candidates }: FlowContext): TripCandidate[] =>
    apis.flightContext
        .all()
        .map((t) => candidates.get(t.tripIndex)?.[0])
        .filter((c): c is TripCandidate => !!c);

async function confirmPriceStep(ctx: FlowContext) {
    const { scenario, apis, vars, state } = ctx;
    const { flightApi, flightContext, confirmApi, recorder } = apis;

    const confirmReq = buildConfirmPriceRequest(flightContext, {
        travelers: travelersForTrips(scenario.travelers, flightContext.all()),
        contact: buildContact(scenario.travelers[0]),
        includeSeats: false,
        includeAncillaries: false,
        extendSessionTtl: true,
    });
    attachAddOns(confirmReq, scenario, vars, state.pending);

    const confirmRes = await recorder.call(() => flightApi.service.confirm_price(confirmReq));
    if (confirmRes.data) recorder.addOutput(() => confirmOutput(confirmRes.data));
    if (stopsAt(scenario, 'confirm price', confirmRes)) return null;

    const signal = retrySignalOf('confirm price', confirmRes, ctx, state.pending);
    if (signal) return signal;

    const quotes = confirmApi.validator.validateAll(confirmRes);
    //confirmApi.validator.validateMatchesRequest(confirmReq, quotes);
    confirmApi.validator.selectAndStore(quotes, flightContext);
    // Chuyến bay và giá không đổi so với Search
    const selected = selectedTripsOf(ctx);
    confirmApi.validator.validateItinerariesMatchSearch(selected, quotes);
    recorder.addWarnings(confirmApi.validator.validatePricesMatchSearch(selected, quotes));
    // Hãng xuất vé, NDC, chi tiết segment, hạng vé, hành lý và tripType không đổi so với Search
    recorder.addWarnings(confirmApi.validator.validateOffersMatchSearch(selected, quotes));
    confirmApi.validator.validateTripTypeMatchSearch(ctx.tripType, quotes, scenario.bookingType === 'MP_RT');
    // Ghế đúng ghế đã chọn
    confirmApi.validator.validateSeatsMatchRequest(confirmReq, quotes);
    return confirmReq;
}

/** Trả false nếu flow phải dừng */
async function createBookingStep(
    ctx: FlowContext,
    confirmReq: Exclude<Awaited<ReturnType<typeof confirmPriceStep>>, null | RetrySignal>,
): Promise<boolean | RetrySignal> {
    const { scenario, apis, log, state, legs, candidates } = ctx;
    const { flightContext, bookingApi, recorder } = apis;

    // Flow yêu cầu xuất vé, hoặc fareOption đã chọn bắt buộc thanh toán khi đặt (payNowRequired): xuất vé luôn
    // (specs/flows/booking.md mục 8); issueTicket là một cờ cho cả order
    const issueTicket = ctx.issueTicket || selectedTripsOf(ctx).some((c) => c.fareOption?.payNowRequired === true);
    const orderReq = buildFlightOrderRequest(flightContext, confirmReq, { issueTicket });
    const bookingRes = await recorder.call(() => bookingApi.service.create(orderReq), {
        input: () => [`issueTicket ${issueTicket}`],
    });
    recorder.addOutput(() => createdOutput(bookingRes.data?.bookings));
    // Ghi cho log trước mọi kiểm tra, với mọi status: assert fail vẫn còn PNR / order
    log.setBookingResponse(bookingRes);
    // Đăng ký PNR để huỷ ở teardown ngay khi có, trước mọi assert: test fail vẫn huỷ booking
    // for (const { pnrNumber, airline } of createdBookingsOf(bookingRes)) {
    //     registerCreatedId({ pnrNumber, airline });
    // }
    if (stopsAt(scenario, 'create booking', bookingRes)) return false;

    if (bookingRes.result !== 'Succeeded' && !isLastAttempt(state) && retryDecisionOf('create booking', bookingRes, RETRYABLE_ERRORS)) {
        // Lỗi được retry: lấy booking thành công (nếu có) và chặng lỗi; bug (1 chuyến có PNR, không rõ chặng lỗi) thì fail cứng
        const expectedKeys = new Map([...candidates].map(([t, l]) => [t, l[0]?.flightKey ?? '']));
        const { data, failedLegs } = bookingApi.validator.validateFailedOrder(bookingRes, orderReq, legs, expectedKeys);

        if ((data.bookings ?? []).length > 0) {
            // Đặt được một phần: giữ booking thành công, lượt sau chỉ đặt chặng lỗi
            bookingApi.validator.validateStatusForRequest(orderReq, data);
            bookingApi.validator.selectAndStore(data, flightContext, issueTicket);
            for (const leg of legs) {
                if (!failedLegs.includes(leg.tripIndex)) state.bookedDays.set(leg.tripIndex, leg.days);
            }
        }
        const signal = retrySignalOf('create booking', bookingRes, ctx, failedLegs);
        if (signal) {
            state.pending = failedLegs;
            return signal;
        }
    }

    const booking = bookingApi.validator.validateAll(bookingRes);
    //bookingApi.validator.validateMatchesRequest(orderReq, booking);
    bookingApi.validator.validateStatusForRequest(orderReq, booking);
    // Đặt đúng chuyến đã chọn ở Search
    bookingApi.validator.validateItinerariesMatchSearch(selectedTripsOf(ctx), booking);
    // Ghế đúng ghế đã chọn
    bookingApi.validator.validateSeatsMatchRequest(orderReq, booking);
    // Giá không đổi so với Confirm price của lượt này (quotation chỉ gồm các chặng còn cần đặt)
    bookingApi.validator.validatePricesMatchConfirm(flightContext.allQuotations(), booking);
    // Ghế và dịch vụ giống Confirm price của lượt này
    bookingApi.validator.validateAddOnsMatchConfirm(flightContext.allQuotations(), booking);
    bookingApi.validator.selectAndStore(booking, flightContext, issueTicket);
    return true;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

/**
 * Chạy một lượt (6 bước): Search → Seat → Ancillary → Confirm price → Create booking cho các chặng còn cần đặt
 * → Retrieve mọi booking đã tạo (gồm booking giữ lại từ lượt đặt được một phần).
 * RetrievedBooking[] = đã tạo và Retrieve được, null = dừng vì đúng lỗi kỳ vọng, RetrySignal = chạy lượt mới.
 */
async function runAttempt(
    scenario: BookingScenario,
    apis: BookingFlowApis,
    state: RetryState,
    log: BookingLogAdapter,
    caseIndex: number | undefined,
    issueTicket: boolean,
    acceptFare?: FareFilter,
): Promise<RetrievedBooking[] | null | RetrySignal> {
    const { recorder, flightContext } = apis;
    recorder.setAttempt(state.attempt);
    // Chọn lại từ đầu: chặng đã đặt không còn trong request của lượt này
    flightContext.clearSelections();

    const search = await recorder.step('1. Search', () => searchStep(scenario, apis, state, acceptFare));
    if (!search) return null;
    if (isRetry(search)) return search;

    const ctx: FlowContext = { scenario, apis, state, vars: {}, caseIndex, issueTicket, log, ...search };

    const seat = await recorder.step('2. Seat offers', () => seatStep(ctx));
    if (seat === false) return null;
    if (isRetry(seat)) return seat;
    const ancillary = await recorder.step('3. Ancillary offers', () => ancillaryStep(ctx));
    if (ancillary === false) return null;
    if (isRetry(ancillary)) return ancillary;

    const confirmReq = await recorder.step('4. Confirm price', () => confirmPriceStep(ctx));
    if (!confirmReq) return null;
    if (isRetry(confirmReq)) return confirmReq;

    const created = await recorder.step('5. Create booking', () => createBookingStep(ctx, confirmReq));
    if (created === false) return null;
    if (isRetry(created)) return created;

    return recorder.step('6. Retrieve booking', () => retrieveStep(apis, { issueTicket }));
}

/**
 * Trả kết quả Retrieve (bước 6) của mọi booking đã tạo và lưu vào FlightContext; ticket / cancel / exchange flow dùng tiếp, không Retrieve lại.
 * null nếu flow dừng sớm vì gặp đúng lỗi kỳ vọng.
 * Thiếu dữ liệu hoặc lỗi có trong RETRYABLE_ERRORS thì đổi dữ liệu và chạy lượt mới, tối đa MAX_ATTEMPTS lượt
 * (specs/flows/booking.md mục 10). Scenario kỳ vọng lỗi chỉ chạy một lượt.
 * options.issueTicket: true thì Create booking xuất vé luôn (exchange flow), mặc định false (booking HOLD);
 * fareOption đã chọn có payNowRequired = true thì vẫn gửi issueTicket = true cho lần gọi đó.
 * options.acceptFare: chỉ đặt fareOption thoả điều kiện (exchange flow: hạng vé đổi được); mặc định lấy fareOption đầu tiên.
 */
export async function runBookingFlow(
    scenario: BookingScenario,
    apis: BookingFlowApis,
    caseIndex: number | undefined,
    { issueTicket = false, acceptFare }: { issueTicket?: boolean; acceptFare?: FareFilter } = {},
): Promise<RetrievedBooking[] | null> {
    const { recorder } = apis;
    const log = createBookingLogAdapter(scenario);
    recorder.useAdapter(log);

    const expectsError = !!scenario.expectedResponse || scenario.expectedStatus !== 200;
    const state: RetryState = {
        attempt: 1,
        maxAttempts: expectsError ? 1 : MAX_ATTEMPTS,
        pending: routeOf(scenario).legs.map((l) => l.tripIndex),
        dateLevel: 0,
        exclude: new Set(),
        excludeAirlines: new Set(),
        bookedDays: new Map(),
        triedShifts: [],
    };

    try {
        for (;;) {
            const result = await runAttempt(scenario, apis, state, log, caseIndex, issueTicket, acceptFare);
            if (!isRetry(result)) return result;

            log.addRetry(state.attempt, { codes: result.codes, legs: result.legs, shift: result.shift });
            for (const key of result.exclude ?? []) state.exclude.add(key);
            for (const airline of result.excludeAirlines ?? []) state.excludeAirlines.add(airline);
            if (result.shiftDate) state.dateLevel += 1;
            state.attempt += 1;
        }
    } finally {
        // Ticket / cancel / exchange flow chạy tiếp trong cùng test: bước của chúng không mang hậu tố lượt
        recorder.setAttempt(undefined);
    }
}
