import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import type { Booking } from '../models/flight-order.model';
import * as MODELS from '../models/rebook.model';
import { RebookResponseSchema } from '../schemas/rebook.schema';
import { travelerKeysOf } from '../utils/divide.util';
import { bookingTag, flightKeysOf, same, toArray } from '../utils/flight.utils';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { BaseValidator } from './base.validator';
import { expectBookingUnchanged } from './booking-unchanged.validator';
import { expectSameTravelers } from './divide-booking.validator';
import { expectFlightInfoPricesConsistent } from './flight-info-price.validator';
import { expectFlightsMatch } from './flight-match.validator';
import { expectPricesMatch } from './price-match.validator';
import { expectTicketsUnchanged } from './refund-ticket.validator';

/** Chuyến bay của `expected` theo dạng ExpectedFlight ('itinerary 1') */
const expectedFlightsOf = (infos: Parameters<typeof flightKeysOf>[0]) =>
    flightKeysOf(infos).map((key, i) => ({ label: `itinerary ${i + 1}`, key }));

/** Validator của REBOOK (đặt lại booking thật): response cùng cấu trúc Create booking */
export class RebookBookingValidator extends BaseValidator<MODELS.RebookResponse> {
    protected readonly name = 'RebookBookingValidator';
    protected readonly schema = RebookResponseSchema;

    /** Response dùng được: có ít nhất một booking */
    protected assertUsable(data: MODELS.RebookResponse): void {
        if (!data.bookings?.length) {
            throw new Error(`[${this.name}] bookings is empty`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<MODELS.RebookResponse>): MODELS.RebookResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Giá trong từng booking tự khớp: từng fare = tổng thành phần, totalPrice = fares + ghế + dịch vụ */
    validateBusiness(data: MODELS.RebookResponse): void {
        (data.bookings ?? []).forEach((b, i) => {
            // flightInfo có thể là object hoặc mảng (như Create booking)
            expectFlightInfoPricesConsistent(bookingTag(b.pnrNumber, i + 1), toArray(b.flightInfo), true);
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST + LƯU BIẾN
    // =====================================================================

    /**
     * Đặt lại một booking thì trả đúng một booking.
     * isOldPnr = "false": PNR trả về phải khác PNR đã gửi; "true": giữ PNR cũ
     */
    validateMatchesRequest(request: MODELS.RebookRequest, data: MODELS.RebookResponse): void {
        const tag = bookingTag(request.pnrNumber);
        const bookings = data.bookings ?? [];
        expect.soft(bookings.length, `${tag}: rebook must return 1 booking, got ${bookings.length}`).toBe(1);
        const keepsPnr = request.isOldPnr === 'true';
        bookings.forEach((b) => {
            expect
                .soft(
                    same(b.pnrNumber, request.pnrNumber),
                    `${tag}: pnrNumber (${b.pnrNumber}) must ${keepsPnr ? 'equal' : 'differ from'} the rebooked PNR when isOldPnr = "${request.isOldPnr}"`,
                )
                .toBe(keepsPnr);
        });
    }

    /** Booking đặt lại (phần tử đầu). PNR bắt buộc cho bước Retrieve nên dùng expect cứng */
    selectRebooked(request: MODELS.RebookRequest, data: MODELS.RebookResponse): Booking & { pnrNumber: string } {
        const booking = data.bookings?.[0];
        const pnrNumber = booking?.pnrNumber?.trim();
        expect(pnrNumber, `${bookingTag(request.pnrNumber)}: rebook returned no pnrNumber`).toBeTruthy();
        return { ...booking, pnrNumber: pnrNumber! };
    }

    /**
     * Đối chiếu với Rebook pricing và Retrieve bước 6: chuyến bay và giá giống Rebook pricing,
     * hành khách (loại + họ tên) giống booking cũ
     */
    validateMatchesPricing(
        rebooked: Booking & { pnrNumber: string },
        pricing: MODELS.PricingRebookResponse,
        before: BookingRetrieveResponse,
    ): void {
        const tag = bookingTag(rebooked.pnrNumber);
        expectFlightsMatch(tag, flightKeysOf(rebooked.flightInfo), 'pricing', expectedFlightsOf(pricing.flightInfo));
        expectPricesMatch(tag, snapshotOfFlightInfos(rebooked.flightInfo), 'pricing', snapshotOfFlightInfos(pricing.flightInfo), { detailed: true });
        expectSameTravelers(tag, travelerKeysOf(rebooked), travelerKeysOf(before));
    }

    /**
     * Retrieve PNR mới sau khi đặt lại: status, chuyến bay và giá giống response Rebook,
     * hành khách giống booking cũ (Retrieve bước 6)
     */
    validateRetrievedRebooked(
        rebooked: Booking & { pnrNumber: string },
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = bookingTag(rebooked.pnrNumber);
        expect.soft(after.status, `${tag} status: (${after.status}) != rebook (${rebooked.status})`).toBe(rebooked.status);
        expectFlightsMatch(tag, flightKeysOf(after.flightInfo), 'rebook', expectedFlightsOf(rebooked.flightInfo));
        expectPricesMatch(tag, snapshotOfFlightInfos(after.flightInfo), 'rebook', snapshotOfFlightInfos(rebooked.flightInfo), { detailed: true });
        expectSameTravelers(tag, travelerKeysOf(after), travelerKeysOf(before));
    }

    /**
     * API đặt lại báo lỗi thì booking cũ phải giữ nguyên: trạng thái, chuyến bay, giá, hành khách và vé giống Retrieve bước 6
     */
    validateUnchangedAfterFailure(
        pnrNumber: string,
        rebookResponse: ApiResponse<unknown>,
        before: BookingRetrieveResponse,
        after: BookingRetrieveResponse,
    ): void {
        const tag = `${bookingTag(pnrNumber)} changed although rebook returned ${rebookResponse.status}`;
        expectBookingUnchanged(tag, before, after);
        expectSameTravelers(tag, travelerKeysOf(after), travelerKeysOf(before));
        expectTicketsUnchanged(tag, before.tickets ?? [], after.tickets ?? []);
    }
}
