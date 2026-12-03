import { test } from '../fixtures/api.fixture';
import { BookingScenario, scenariosByBookingType, type BookingType } from '../data/booking.data';
import { runBookingFlow } from '../flow/booking.flow';

const BOOKING_TYPES: { type: BookingType; title: string }[] = [
    { type: 'OW', title: 'ONE WAY' },
    //{ type: 'RT', title: 'ROUND TRIP' },
    //{ type: 'MP_RT', title: 'MULTI PROVIDER ROUND TRIP' },
    //{ type: 'MC', title: 'MULTI CITY' },
];

// Tuỳ cấu trúc scenario của bạn, ví dụ: scenario.seatPicks?.length > 0
const hasSeat = (scenario: BookingScenario) => (scenario.seatOfferRequests?.length ?? 0) > 0;

for (const { type, title } of BOOKING_TYPES) {
    let seatCaseIndex = 0;
     let prevAirline: string | undefined;

    test.describe(`Booking Flow - ${title}`, () => {
        for (const scenario of scenariosByBookingType(type)) {

             // Khác hãng với item trước thì reset
            if (scenario.airlines[0] !== prevAirline) {
                seatCaseIndex = 0;
                prevAirline = scenario.airlines[0];
            }
            // Chỉ case có chọn ghế mới nhận index và làm tăng bộ đếm
            const idx = hasSeat(scenario) ? seatCaseIndex++ : undefined;

            test(
                scenario.name,
                { tag: scenario.tags },
                async ({ flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, recorder }) => {
                    await runBookingFlow(
                        scenario,
                        { flightApi, flightContext, seatApi, ancillaryApi, confirmApi, bookingApi, recorder },
                        idx,
                    );
                },
            );
        }
    });
}