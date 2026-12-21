import { test } from '../fixtures/api.fixture';
import { BookingScenario, refundScenariosByBookingType, testDetailsOf, type AfterBookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';
import { runRefundFlow } from '../flow/refund.flow';

const BOOKING_TYPES: { type: AfterBookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    { type: 'RT', title: 'ROUND TRIP' },
    { type: 'MC', title: 'MULTI CITY' },
];

/** Timeout mỗi test (ms): booking flow (6 bước: tối đa MAX_ATTEMPTS lượt + retrieve) + tính giá hoàn + hoàn vé + retrieve */
const TEST_TIMEOUT_MS: Record<AfterBookingType, number> = {
    OW: 420_000,
    RT: 520_000,
    MC: 780_000,
};

/** Booking flow có 6 bước (gồm Retrieve), refund flow đánh số tiếp từ 7 (7. Refund pricing, 8. Refund booking, 9. Retrieve booking) */
const REFUND_FIRST_STEP = 7;

/** Scenario có chọn ghế: nhận caseIndex để các test song song chọn ghế khác nhau */
const hasSeat = (scenario: BookingScenario) => (scenario.seatOfferRequests?.length ?? 0) > 0;

for (const { type, title } of BOOKING_TYPES) {
    let seatCaseIndex = 0;
    let prevAirline: string | undefined;

    test.describe(`Refund Flow - ${title}`, () => {
        // Không retry: retry tạo thêm booking và xuất thêm vé
        test.describe.configure({ timeout: TEST_TIMEOUT_MS[type], retries: 0 });

        for (const scenario of refundScenariosByBookingType(type)) {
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
                    flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi,
                    retrieveApi, refundPricingApi, refundApi, recorder, registerCreatedId,
                }) => {
                    const retrieved = await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId },
                        idx,
                        { issueTicket: true },
                    );
                    if (!retrieved) return;
                    await runRefundFlow(
                        { refundPricingApi, refundApi, retrieveApi, recorder },
                        retrieved,
                        scenario,
                        REFUND_FIRST_STEP,
                    );
                },
            );
        }
    });
}
