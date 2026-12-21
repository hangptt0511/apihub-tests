import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import * as MODELS from '../models/rebook.model';
import { PricingRebookResponseSchema } from '../schemas/rebook.schema';
import { bookingTag, flightKeysOf } from '../utils/flight.utils';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { BaseValidator } from './base.validator';
import { expectFlightInfoPricesConsistent } from './flight-info-price.validator';
import { expectFlightsMatch } from './flight-match.validator';
import { expectPricesMatch } from './price-match.validator';

/** Validator của PRICING_REBOOK: flightInfo (chuyến bay, giá) và pricingKey */
export class RebookPricingValidator extends BaseValidator<MODELS.PricingRebookResponse> {
    protected readonly name = 'RebookPricingValidator';
    protected readonly schema = PricingRebookResponseSchema;

    /** Response dùng được: flightInfo có ít nhất một itinerary */
    protected assertUsable(data: MODELS.PricingRebookResponse): void {
        if (!data.flightInfo?.itineraries?.length) {
            throw new Error(`[${this.name}] flightInfo.itineraries is empty`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ. `pnrNumber`: PNR đã gửi, response không có PNR để gắn tag */
    validateAll(response: ApiResponse<MODELS.PricingRebookResponse>, pnrNumber: string): MODELS.PricingRebookResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(pnrNumber, data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Giá tự khớp: từng fare = tổng thành phần, totalPrice = fares + ghế + dịch vụ (cùng rule với Retrieve) */
    validateBusiness(pnrNumber: string, data: MODELS.PricingRebookResponse): void {
        expectFlightInfoPricesConsistent(bookingTag(pnrNumber), [data.flightInfo], false);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI REQUEST
    // =====================================================================

    /**
     * Đối chiếu với Retrieve bước 6: cùng chuyến bay (expect.soft).
     * Giá có thể đổi khi tính lại (specs/flows/rebook.md Q3) nên lệch giá chỉ trả về cảnh báo, flow gọi recorder.addWarnings
     */
    validateMatchesBooking(pnrNumber: string, before: BookingRetrieveResponse, data: MODELS.PricingRebookResponse): string[] {
        const tag = bookingTag(pnrNumber);
        const expected = flightKeysOf(before.flightInfo).map((key, i) => ({ label: `itinerary ${i + 1}`, key }));
        expectFlightsMatch(tag, flightKeysOf(data.flightInfo), 'retrieve', expected);

        const warnings: string[] = [];
        expectPricesMatch(tag, snapshotOfFlightInfos(data.flightInfo), 'retrieve', snapshotOfFlightInfos(before.flightInfo), { warnings });
        return warnings;
    }

    /** pricingKey bắt buộc cho bước REBOOK nên dùng expect cứng */
    selectPricingKey(pnrNumber: string, data: MODELS.PricingRebookResponse): string {
        const pricingKey = data.pricingKey?.trim();
        expect(pricingKey, `${bookingTag(pnrNumber)}: rebook pricing returned no pricingKey`).toBeTruthy();
        return pricingKey!;
    }
}
