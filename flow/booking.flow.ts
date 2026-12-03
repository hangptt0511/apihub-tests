import { expect, test } from '@playwright/test';
import type { ApiFixtures } from '../fixtures/api.fixture';
import { buildFlightSearchRequest, futureDate } from '../data/flight-search.data';
import type { BookingScenario, BookingType, TemplateVars } from '../data/booking.data';
import {
    buildAncillaryOfferRequest,
    buildConfirmPriceRequest,
    buildFlightOrderRequest,
    buildSeatOfferRequest,
} from '../utils/flight.utils';
import {
    ancillaryVars,
    attachAddOns,
    buildContact,
    maxVarIndex,
    seatVars,
    stopsAtExpectedError,
    toTraveler,
} from '../utils/booking-flow.utils';

/** Các fixture flow cần dùng, lấy từ api.fixture (cần export type ApiFixtures ở đó) */
export type BookingFlowApis = Pick<
    ApiFixtures,
    'flightApi' | 'flightContext' | 'seatApi' | 'ancillaryApi' | 'confirmApi' | 'bookingApi' | 'recorder'
>;

type Trip = ReturnType<BookingFlowApis['flightContext']['get']>;
type Offer = ReturnType<BookingFlowApis['flightApi']['validator']['validateAll']>[number];

/** Chuyến đã chọn cho từng originDestination, tripIndex bắt đầu từ 1 theo thứ tự trong request */
interface SelectedTrip {
    tripIndex: number;
    trip: Trip;
    offer: Offer;
}

/** Dữ liệu các bước sau cần từ bước Search */
interface FlowContext {
    scenario: BookingScenario;
    apis: BookingFlowApis;
    /** Biến lấy từ response Seat/Ancillary, dùng cho resolve data ở ConfirmPrice */
    vars: TemplateVars;
    trips: SelectedTrip[];
    caseIndex?: number;
}

/* ------------------------------------------------------------------ */
/* Request Search theo loại booking                                    */
/* ------------------------------------------------------------------ */

const DEPARTURE_DAYS = 15;

/** Điều chỉnh tuyến bay và tripType theo cách API của bạn nhận từng loại booking */
const searchRouteOf = (bookingType: BookingType) => {
    switch (bookingType) {
        case 'OW':
            return {
                tripType: 'ONE_WAY',
                originDestinations: [
                    { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(DEPARTURE_DAYS) },
                ],
            } as const;
        case 'RT':
        case 'MP_RT':
            return {
                tripType: 'RETURN',
                originDestinations: [
                    { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(DEPARTURE_DAYS) },
                    { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'SGN', departureDate: futureDate(DEPARTURE_DAYS + 5) },
                ],
            } as const;
        case 'MC':
            return {
                tripType: 'MULTI_CITY',
                originDestinations: [
                    { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(DEPARTURE_DAYS) },
                    { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'DAD', departureDate: futureDate(DEPARTURE_DAYS + 3) },
                ],
            } as const;
    }
};

const buildSearchRequestOf = (scenario: BookingScenario) => {
    const route = searchRouteOf(scenario.bookingType ?? 'OW');
    return buildFlightSearchRequest({
        tripType: route.tripType,
        originDestinations: route.originDestinations.map((leg) => ({ ...leg })),
        travelerCount: { adult: scenario.adult, child: scenario.child, infant: scenario.infant },
        airlines: scenario.airlines,
    });
};

/* ------------------------------------------------------------------ */
/* Các bước của flow                                                   */
/* Quy ước: bước trả null/false khi flow dừng vì đã gặp đúng lỗi mong đợi */
/* (expectedStatus khác 200). Không throw để test.step không bị đánh dấu fail. */
/* ------------------------------------------------------------------ */

const stopsAt = (
    scenario: BookingScenario,
    step: string,
    res: Parameters<typeof stopsAtExpectedError>[1],
): boolean => stopsAtExpectedError(step, res, scenario.expectedStatus);

async function searchStep(scenario: BookingScenario, apis: BookingFlowApis) {
    const { flightApi, flightContext, recorder } = apis;

    const searchReq = buildSearchRequestOf(scenario);
    const searchRes = await recorder.call('search', searchReq, () => flightApi.service.search(searchReq));
    if (stopsAt(scenario, 'search', searchRes)) return null;

    const offers = flightApi.validator.validateAll(searchRes);
    flightApi.validator.validateEachTripHasOffer(searchReq, offers);
    flightApi.validator.validateOffersMatchRequest(searchReq, offers);
    flightApi.validator.validateBookableFields(offers);
    flightApi.validator.selectAndStore(searchReq, offers, flightContext, scenario.airlines?.map((od) => ({ airline: od })) ?? []);

    // Mỗi originDestination một chuyến, thứ tự và số lượng theo request
    const tripCount = searchRouteOf(scenario.bookingType ?? 'OW').originDestinations.length;
    const trips = Array.from({ length: tripCount }, (_, i): SelectedTrip => {
        const tripIndex = i + 1;
        const trip = flightContext.get(tripIndex);
        const offer = offers.find((o) => o.flightOfferId === trip.flightOfferId);
        if (!offer) {
            throw new Error(`Không tìm thấy offer của chặng ${tripIndex} (flightOfferId=${trip.flightOfferId}) trong response search`);
        }
        return { tripIndex, trip, offer };
    });

    return { trips };
}

const TRIP_LEGS = [
    { leg: 'D', tripIndex: 1 },
    { leg: 'R', tripIndex: 2 },
] as const;

async function seatStep({ scenario, apis, vars, trips, caseIndex }: FlowContext): Promise<boolean> {
    const { flightApi, flightContext, seatApi, recorder } = apis;

    for (const { leg, tripIndex } of TRIP_LEGS) {
        const seatCount = maxVarIndex(scenario.seatOfferRequests, `rowNumber${leg}`);
        if (seatCount === 0) continue; // chặng này không chọn ghế

        const selected = trips[tripIndex - 1];
        if (!selected) {
            throw new Error(`Scenario cần ghế chặng ${leg} nhưng search chỉ có ${trips.length} chặng`);
        }
        const { trip } = selected;

        const seatReq = buildSeatOfferRequest(trip);
        const seatRes = await recorder.call('seat offers', seatReq, () => flightApi.service.seat(seatReq));
        if (stopsAt(scenario, 'seat offers', seatRes)) return false;

        const seatData = seatApi.validator.validateAll(seatRes);
        const seats = seatApi.validator.selectAndStore(seatData, flightContext, { tripIndex: 1, seatCount: 3, seatStart: caseIndex !== undefined ? caseIndex * 3 : undefined });

        Object.assign(vars, seatVars(seatData.seatSessionKey!, seats, leg));
    }
    return true;
}

/** Trả false nếu flow phải dừng */
async function ancillaryStep({ scenario, apis, vars, trips }: FlowContext): Promise<boolean> {
    const { flightApi, flightContext, ancillaryApi, recorder } = apis;

    for (const { leg, tripIndex } of TRIP_LEGS) {
        // Số lần gọi Ancillary Offer của chặng này, mỗi món ăn một lần gọi riêng nên có sessionKey riêng
        const ancillaryCalls = maxVarIndex(scenario.ancillaryOfferRequests, `ancillarySessionKey${leg}`);
        if (ancillaryCalls === 0) continue; // chặng này không mua dịch vụ

        const selected = trips[tripIndex - 1];
        if (!selected) {
            throw new Error(`Scenario cần dịch vụ chặng ${leg} nhưng search chỉ có ${trips.length} chặng`);
        }
        const { trip } = selected;

        const baggageCount = maxVarIndex(scenario.ancillaryOfferRequests, `baggageId${leg}`);
        const mealCount = maxVarIndex(scenario.ancillaryOfferRequests, `mealId${leg}`);

        for (let k = 1; k <= ancillaryCalls; k++) {
            const label = `ancillary offers (${leg}) #${k}`;
            const ancReq = buildAncillaryOfferRequest(trip);
            const ancRes = await recorder.call(label, ancReq, () => flightApi.service.ancillaries(ancReq));
            if (stopsAt(scenario, label, ancRes)) return false;

            const ancData = ancillaryApi.validator.validateAll(ancRes);
            vars[`ancillarySessionKey${leg}${k}`] = ancData.ancillarySessionKey!;

            // Chỉ lần gọi đầu chọn baggage và meal, các lần sau chỉ cần sessionKey riêng cho từng món
            if (k === 1) {
                const selection = ancillaryApi.validator.selectAndStore(ancData, flightContext, {
                    tripIndex,
                    baggageCount,
                    mealCount,
                });
                Object.assign(vars, ancillaryVars(selection, leg));
            }
        }
    }
    return true;
}

async function confirmPriceStep({ scenario, apis, vars }: FlowContext) {
    const { flightApi, flightContext, confirmApi, recorder } = apis;

    const confirmReq = buildConfirmPriceRequest(flightContext, {
        travelers: scenario.travelers.map(toTraveler),
        contact: buildContact(scenario.travelers[0]),
        includeSeats: false,
        includeAncillaries: false,
        extendSessionTtl: true,
    });
    attachAddOns(confirmReq, scenario, vars);

    const confirmRes = await recorder.call('confirm price', confirmReq, () => flightApi.service.confirm_price(confirmReq));
    if (stopsAt(scenario, 'confirm price', confirmRes)) return null;

    const quotes = confirmApi.validator.validateAll(confirmRes);
    //confirmApi.validator.validateMatchesRequest(confirmReq, quotes);
    confirmApi.validator.selectAndStore(quotes, flightContext);
    return confirmReq;
}

/** Trả false nếu flow phải dừng */
async function createBookingStep(
    { scenario, apis }: FlowContext,
    confirmReq: NonNullable<Awaited<ReturnType<typeof confirmPriceStep>>>,
): Promise<boolean> {
    const { flightContext, bookingApi, recorder } = apis;

    const orderReq = buildFlightOrderRequest(flightContext, confirmReq, { issueTicket: false });
    const bookingRes = await recorder.call('create booking', orderReq, () => bookingApi.service.create(orderReq));
    if (stopsAt(scenario, 'create booking', bookingRes)) return false;

    const booking = bookingApi.validator.validateAll(bookingRes);
    //bookingApi.validator.validateMatchesRequest(orderReq, booking);
    bookingApi.validator.validateStatusForRequest(orderReq, booking);
    bookingApi.validator.selectAndStore(booking, flightContext);
    return true;
}

/* ------------------------------------------------------------------ */
/* Flow chính                                                          */
/* ------------------------------------------------------------------ */

export async function runBookingFlow(scenario: BookingScenario, apis: BookingFlowApis, caseIndex: number | undefined): Promise<void> {
    const search = await test.step('1. Search', () => searchStep(scenario, apis));
    if (!search) return;

    const ctx: FlowContext = { scenario, apis, vars: {}, caseIndex, ...search };

    if (!(await test.step('2. Seat offers', () => seatStep(ctx)))) return;
    if (!(await test.step('3. Ancillary offers', () => ancillaryStep(ctx)))) return;

    const confirmReq = await test.step('4. Confirm price', () => confirmPriceStep(ctx));
    if (!confirmReq) return;

    if (!(await test.step('5. Create booking', () => createBookingStep(ctx, confirmReq)))) return;
}