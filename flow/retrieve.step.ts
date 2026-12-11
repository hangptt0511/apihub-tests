import type { ApiRecorder } from '../core/api-recorder';
import type { FlightContext } from '../core/flight-context';
import type { BookingService } from '../services/booking.service';
import type { BookingRetrieveValidator } from '../validators/booking-retrieve.validator';
import type * as BR_MODELS from '../models/booking-retrieve.model';
import { buildRetrieveRequest } from '../utils/flight.utils';

type ApiFeature<S, V> = { service: S; validator: V };

/** Fixture bước Retrieve cần (bước 6 của booking flow; kết quả dùng tiếp ở ticket / cancel flow) */
export interface RetrieveStepApis {
    flightContext: FlightContext;
    retrieveApi: ApiFeature<BookingService, BookingRetrieveValidator>;
    recorder: ApiRecorder;
}

/** Booking sau Retrieve: request đã gửi + data đã validate, dùng để dựng request bước sau */
export interface RetrievedBooking {
    request: BR_MODELS.BookingRetrieveRequest;
    data: BR_MODELS.BookingRetrieveResponse;
}

/**
 * Retrieve mọi booking đã lưu trong FlightContext (do booking flow tạo, mọi lượt retry; MP_RT có 2 PNR).
 * Chạy bên trong recorder.step của flow gọi nó.
 */
export async function retrieveStep({ flightContext, retrieveApi, recorder }: RetrieveStepApis): Promise<RetrievedBooking[]> {
    const bookings = flightContext.allBookings();
    if (bookings.length === 0) {
        throw new Error('[RetrieveStep] No booking in FlightContext. Run the booking flow first.');
    }

    const retrieved: RetrievedBooking[] = [];
    for (const booking of bookings) {
        const request = buildRetrieveRequest(booking);
        // Nhiều PNR: mỗi PNR một bước con ('6.1 Retrieve booking ABC123'); một PNR: '6 retrieve booking ABC123'
        await recorder.subStep(request.pnrNumber, bookings.length, async () => {
            const res = await recorder.call(() => retrieveApi.service.retrieve(request));

            const data = retrieveApi.validator.validateAll(res);
            retrieveApi.validator.validateMatchesRequest(request, data);
            // Giá không đổi so với lúc Create booking (lưu trong FlightContext)
            retrieveApi.validator.validatePricesMatchCreated(booking, data);
            retrieved.push({ request, data });
        });
    }
    return retrieved;
}
