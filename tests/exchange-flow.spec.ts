import { test } from '../fixtures/api.fixture';
import { BookingScenario, exchangeScenariosByBookingType, testDetailsOf, type AfterBookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';
import { runExchangeFlow } from '../flow/exchange.flow';
import { exchangeBookingFareFilterOf } from '../utils/exchange.util';

const BOOKING_TYPES: { type: AfterBookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    { type: 'RT', title: 'ROUND TRIP' },
    { type: 'MC', title: 'MULTI CITY' },
];

/** Timeout mỗi test (ms): booking flow (6 bước: tối đa MAX_ATTEMPTS lượt + retrieve) + tìm chuyến mới theo PNR + tính giá đổi vé 2 lần */
const TEST_TIMEOUT_MS: Record<AfterBookingType, number> = {
    OW: 420_000,
    RT: 520_000,
    MC: 780_000,
};

/** Booking flow có 6 bước (gồm Retrieve), exchange flow đánh số tiếp từ 7 (7. Flight search by PNR, 8. Exchange pricing, 9. Exchange booking, 10. Kibana logs, 11. Retrieve booking) */
const EXCHANGE_FIRST_STEP = 7;

/** Scenario có chọn ghế: nhận caseIndex để các test song song chọn ghế khác nhau */
const hasSeat = (scenario: BookingScenario) => (scenario.seatOfferRequests?.length ?? 0) > 0;

for (const { type, title } of BOOKING_TYPES) {
    let seatCaseIndex = 0;
    let prevAirline: string | undefined;

    test.describe(`Exchange Flow - ${title}`, () => {
        // Không retry: retry tạo thêm booking và xuất thêm vé
        test.describe.configure({ timeout: TEST_TIMEOUT_MS[type], retries: 0 });

        for (const scenario of exchangeScenariosByBookingType(type)) {
            // Khác hãng với item trước thì reset
            if (scenario.airlines[0] !== prevAirline) {
                seatCaseIndex = 0;
                prevAirline = scenario.airlines[0];
            }
            // Chỉ case có chọn ghế mới nhận index và làm tăng bộ đếm
            const idx = hasSeat(scenario) ? seatCaseIndex++ : undefined;

            // Scenario có skipReason: vẫn hiện trong report, trạng thái Skipped
            (scenario.skipReason ? test.skip : test)(
                `${scenario.id} - ${scenario.name}`,
                testDetailsOf(scenario),
                async ({
                    flightApi, flightByPnrApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi,
                    retrieveApi, exchangePricingApi, exchangeApi, kibanaLogApi, recorder, registerCreatedId,
                }) => {
                    const retrieved = await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId },
                        idx,
                        { issueTicket: true, acceptFare: exchangeBookingFareFilterOf(scenario.exchangeOptions) },
                    );
                    if (!retrieved) return;
                    await runExchangeFlow(
                        { flightByPnrApi, exchangePricingApi, exchangeApi, retrieveApi, kibanaLogApi, recorder },
                        retrieved,
                        EXCHANGE_FIRST_STEP,
                        scenario.exchangeOptions,
                    );
                },
            );
        }
    });
}
