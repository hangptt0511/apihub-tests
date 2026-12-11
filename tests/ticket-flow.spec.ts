import { test } from '../fixtures/api.fixture';
import { BookingScenario, testDetailsOf, ticketScenariosByBookingType, type AfterBookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';
import { runTicketFlow } from '../flow/ticket.flow';

const BOOKING_TYPES: { type: AfterBookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    { type: 'RT', title: 'ROUND TRIP' },
    { type: 'MC', title: 'MULTI CITY' },
];

/** Timeout mỗi test (ms): booking flow (6 bước: tối đa MAX_ATTEMPTS lượt + retrieve) + ticket issue */
const TEST_TIMEOUT_MS: Record<AfterBookingType, number> = {
    OW: 360_000,
    RT: 460_000,
    MC: 660_000,
};

/** Booking flow có 6 bước (gồm Retrieve), ticket flow đánh số tiếp từ 7 (7. Ticket issue, 8. Retrieve booking) */
const TICKET_FIRST_STEP = 7;

/** Scenario có chọn ghế: nhận caseIndex để các test song song chọn ghế khác nhau */
const hasSeat = (scenario: BookingScenario) => (scenario.seatOfferRequests?.length ?? 0) > 0;

for (const { type, title } of BOOKING_TYPES) {
    let seatCaseIndex = 0;
    let prevAirline: string | undefined;

    test.describe(`Ticket Flow - ${title}`, () => {
        // Không retry: retry tạo thêm booking và xuất thêm vé
        test.describe.configure({ timeout: TEST_TIMEOUT_MS[type], retries: 0 });

        for (const scenario of ticketScenariosByBookingType(type)) {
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
                    retrieveApi, issueApi, recorder, registerCreatedId,
                }) => {
                    const retrieved = await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, retrieveApi, recorder, registerCreatedId },
                        idx,
                    );
                    if (!retrieved) return;
                    await runTicketFlow({ flightContext, issueApi, retrieveApi, recorder }, retrieved, TICKET_FIRST_STEP);
                },
            );
        }
    });
}
