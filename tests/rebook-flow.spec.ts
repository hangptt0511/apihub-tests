import { test } from '../fixtures/api.fixture';
import { rebookScenariosByBookingType, testDetailsOf, type AfterBookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';
import { runRebookFlow } from '../flow/rebook.flow';

const BOOKING_TYPES: { type: AfterBookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    { type: 'RT', title: 'ROUND TRIP' },
    { type: 'MC', title: 'MULTI CITY' },
];

/** Timeout mỗi test (ms): booking flow (6 bước: tối đa MAX_ATTEMPTS lượt + retrieve) + tính giá + đặt lại + retrieve */
const TEST_TIMEOUT_MS: Record<AfterBookingType, number> = {
    OW: 420_000,
    RT: 520_000,
    MC: 780_000,
};

/** Booking flow có 6 bước (gồm Retrieve), rebook flow đánh số tiếp từ 7 (7. Rebook pricing, 8. Rebook, 9. Retrieve booking) */
const REBOOK_FIRST_STEP = 7;

for (const { type, title } of BOOKING_TYPES) {
    test.describe(`Rebook Flow - ${title}`, () => {
        // Không retry: retry tạo thêm booking và đặt lại thêm PNR
        test.describe.configure({ timeout: TEST_TIMEOUT_MS[type], retries: 0 });

        for (const scenario of rebookScenariosByBookingType(type)) {
            // Scenario có skipReason: vẫn hiện trong report, trạng thái Skipped
            (scenario.skipReason ? test.skip : test)(
                `${scenario.id} - ${scenario.name}`,
                testDetailsOf(scenario),
                async ({
                    flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi,
                    retrieveApi, rebookPricingApi, rebookApi, recorder, registerCreatedId,
                }) => {
                    // Booking không add-on nên không cần caseIndex chọn ghế
                    const retrieved = await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId },
                        undefined,
                        { issueTicket: !!scenario.rebookOptions?.issueTicket },
                    );
                    if (!retrieved) return;
                    await runRebookFlow(
                        { rebookPricingApi, rebookApi, retrieveApi, recorder },
                        retrieved,
                        scenario,
                        REBOOK_FIRST_STEP,
                    );
                },
            );
        }
    });
}
