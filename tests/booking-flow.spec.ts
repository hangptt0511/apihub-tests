import { test } from '../fixtures/api.fixture';
import { BookingScenario, scenariosByBookingType, testDetailsOf, type BookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';

const BOOKING_TYPES: { type: BookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    { type: 'RT', title: 'ROUND TRIP' },
    { type: 'MP_RT', title: 'MULTI PROVIDER ROUND TRIP' },
    { type: 'MC', title: 'MULTI CITY' },
];

/** Timeout mỗi test (ms): gồm search, seat, ancillary, confirm price, create booking và retrieve, đủ cho MAX_ATTEMPTS lượt retry (specs/flows/booking.md mục 10) */
const TEST_TIMEOUT_MS: Record<BookingType, number> = {
    OW: 300_000,
    RT: 400_000,
    MP_RT: 400_000,
    MC: 600_000,
};

/** Scenario có chọn ghế: nhận caseIndex để các test song song chọn ghế khác nhau */
const hasSeat = (scenario: BookingScenario) => (scenario.seatOfferRequests?.length ?? 0) > 0;

for (const { type, title } of BOOKING_TYPES) {
    let seatCaseIndex = 0;
    let prevAirline: string | undefined;

    test.describe(`Booking Flow - ${title}`, () => {
        // Không retry: retry tạo thêm booking HOLD và làm log bị lặp (specs/test-logging.md mục 6.5)
        test.describe.configure({ timeout: TEST_TIMEOUT_MS[type], retries: 0 });

        for (const scenario of scenariosByBookingType(type)) {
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
                async ({ flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId }) => {
                    await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId },
                        idx,
                    );
                },
            );
        }
    });
}