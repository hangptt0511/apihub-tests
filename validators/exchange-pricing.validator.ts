import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import * as MODELS from '../models/exchange-issue-booking.model';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { PricingExchangeIssueBookingResponseSchema } from '../schemas/exchange-issue-booking.schema';
import { amountOf, exchangeFeeOf } from '../utils/exchange.util';
import { bookingTag, priceMismatchMessage, round2, same, type TripCandidate } from '../utils/flight.utils';
import { BaseValidator } from './base.validator';

/** Phần fare của Flight search by PNR cần để đối chiếu giá */
interface PricedFare {
    travelerId?: string;
    travelerType?: string;
    price?: { total?: number };
}

/** Validator của PRICING_EXCHANGE: giá đổi vé và pricingKey */
export class ExchangePricingValidator extends BaseValidator<MODELS.PricingExchangeIssueBookingResponse> {
    protected readonly name = 'ExchangePricingValidator';
    protected readonly schema = PricingExchangeIssueBookingResponseSchema;

    /** Response dùng được: có ít nhất một fare */
    protected assertUsable(data: MODELS.PricingExchangeIssueBookingResponse): void {
        if (!data.fares || data.fares.length === 0) {
            throw new Error(`[${this.name}] fares is empty`);
        }
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path. Response không có PNR nên nhận từ request */
    validateAll(response: ApiResponse<MODELS.PricingExchangeIssueBookingResponse>, pnrNumber: string): MODELS.PricingExchangeIssueBookingResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        this.validateBusiness(data, pnrNumber);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    /** Giá từng hành khách, rồi công thức phí */
    validateBusiness(data: MODELS.PricingExchangeIssueBookingResponse, pnrNumber: string): void {
        this.validateChangePrices(data, pnrNumber);
        this.validateFees(data, pnrNumber);
    }

    /** Mỗi fare có đủ currency, phí, giá cũ, giá mới và không âm. */
    private validateChangePrices(data: MODELS.PricingExchangeIssueBookingResponse, pnrNumber: string): void {
        (data.fares ?? []).forEach((fare) => {
            const tag = `${bookingTag(pnrNumber)} fares.travelerId (${fare.travelerId})`;
            const price = fare.changePrice;

            expect.soft(price, `${tag}: missing changePrice`).toBeTruthy();
            if (!price) return;

            expect.soft(price.currency, `${tag}: missing changePrice.currency`).toBeTruthy();
            expect.soft(amountOf(price.fee), `${tag}: changePrice.fee must be a number >= 0, got ${JSON.stringify(price.fee ?? null)}`)
                .toBeGreaterThanOrEqual(0);
            expect.soft(price.oldPrice ?? NaN, `${tag}: changePrice.oldPrice must be >= 0, got ${price.oldPrice ?? null}`)
                .toBeGreaterThanOrEqual(0);
            expect.soft(price.newPrice ?? NaN, `${tag}: changePrice.newPrice must be >= 0, got ${price.newPrice ?? null}`)
                .toBeGreaterThanOrEqual(0);
        });
    }

    /**
     * Số tiền phải trả của từng hành khách: amountDue = newPrice - oldPrice (newPrice đã gồm fee), tối thiểu bằng fee
     * vì chuyến mới rẻ hơn thì không hoàn chênh lệch. Tổng phí: fee của response = tổng fee các hành khách.
     * fee / oldPrice / newPrice thiếu hoặc không phải số do validateChangePrices báo, ở đây bỏ qua phép so đó.
     */
    private validateFees(data: MODELS.PricingExchangeIssueBookingResponse, pnrNumber: string): void {
        const tag = bookingTag(pnrNumber);
        const fares = data.fares ?? [];

        fares.forEach(({ travelerId, changePrice: price }) => {
            if (!price) return;
            const ft = `${tag} fares.travelerId (${travelerId})`;
            const amountDue = amountOf(price.amountDue);
            expect
                .soft(amountDue, `${ft}: changePrice.amountDue must be a number, got ${JSON.stringify(price.amountDue ?? null)}`)
                .not.toBeNaN();

            const fee = amountOf(price.fee);
            const priceDiff = round2(amountOf(price.newPrice) - amountOf(price.oldPrice));
            // Math.max trả NaN nếu một trong hai là NaN
            const expected = Math.max(priceDiff, fee);
            if (Number.isNaN(amountDue) || Number.isNaN(expected)) return;
            const source = priceDiff < fee ? `fee (newPrice - oldPrice ${priceDiff} is lower)` : 'newPrice - oldPrice';
            expect
                .soft(amountDue, priceMismatchMessage(`${ft} amountDue`, amountDue, source, expected))
                .toBeCloseTo(expected, 2);
        });

        const totalFee = amountOf(data.fee);
        expect.soft(totalFee, `${tag}: fee must be a number, got ${JSON.stringify(data.fee ?? null)}`).not.toBeNaN();
        const sumFees = exchangeFeeOf(data);
        if (Number.isNaN(totalFee) || Number.isNaN(sumFees)) return;
        expect
            .soft(totalFee, priceMismatchMessage(`${tag} fee`, totalFee, 'sum of fares fee', sumFees))
            .toBeCloseTo(sumFees, 2);
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI CHUYẾN MỚI VÀ BOOKING
    // =====================================================================

    /** Mỗi hành khách của booking (Retrieve) có giá đổi, đúng travelerType, không có hành khách lạ */
    validateTravelersMatchBooking(
        pnrNumber: string,
        booking: BookingRetrieveResponse,
        data: MODELS.PricingExchangeIssueBookingResponse,
    ): void {
        const tag = bookingTag(pnrNumber);
        const travelers = booking.travelers ?? [];
        const fares = data.fares ?? [];

        travelers.forEach((t) => {
            const fare = fares.find((f) => same(f.travelerId, t.id));
            expect.soft(fare, `${tag}: traveler ${t.id} has no exchange fare`).toBeDefined();
            if (fare) {
                expect.soft(fare.travelerType, `${tag}: travelerType of traveler ${t.id} in exchange fare differs from booking`)
                    .toBe(t.travelerType);
            }
        });
        fares.forEach((f) => {
            expect.soft(
                travelers.some((t) => same(t.id, f.travelerId)),
                `${tag}: exchange fare of traveler ${f.travelerId} is not in booking`,
            ).toBe(true);
        });
    }

    /**
     * newPrice ghép theo travelerId + travelerType: = price.total trong fareOption đã chọn (Flight search by PNR) + fee, thấp hơn oldPrice thì API trả bằng oldPrice.
     * Không so oldPrice với Retrieve: fares[].price.total của Retrieve là giá của mọi itinerary, oldPrice chỉ là phần cần đổi.
     * Thiếu changePrice hoặc giá do validateChangePrices báo, ở đây bỏ qua phép so đó.
     */
    validatePricesMatchSources(
        pnrNumber: string,
        offer: TripCandidate,
        data: MODELS.PricingExchangeIssueBookingResponse,
    ): void {
        (data.fares ?? []).forEach((fare) => {
            const tag = `${bookingTag(pnrNumber)} fares.travelerId (${fare.travelerId})`;
            const oldPrice = amountOf(fare.changePrice?.oldPrice);
            const newPrice = amountOf(fare.changePrice?.newPrice);
            const fee = amountOf(fare.changePrice?.fee);

            const offerTotal = this.sourceTotalOf(tag, fare, 'search by PNR', offer.fareOption?.fares ?? []);
            const offerWithFee = round2(offerTotal + fee);
            if (!Number.isNaN(newPrice) && !Number.isNaN(oldPrice) && !Number.isNaN(offerWithFee)) {
                const isLower = offerWithFee < oldPrice;
                const offerSource = `search by PNR (${round2(offerTotal)}) + fee (${fee})`;
                const source = isLower ? `oldPrice (${offerSource} is lower)` : `${offerSource} =`;
                const expected = isLower ? oldPrice : offerWithFee;
                expect
                    .soft(newPrice, priceMismatchMessage(`${tag} newPrice`, newPrice, source, expected))
                    .toBeCloseTo(expected, 2);
            }
        });
    }

    /** price.total của hành khách ở bước nguồn; không tìm thấy thì ghi lỗi soft và trả NaN */
    private sourceTotalOf(tag: string, fare: MODELS.RebookFare, source: string, sourceFares: PricedFare[]): number {
        const total = amountOf(
            sourceFares.find((f) => same(f.travelerId, fare.travelerId) && same(f.travelerType, fare.travelerType))?.price?.total,
        );
        expect
            .soft(total, `${tag}: ${source} has no price.total for ${fare.travelerType} ${fare.travelerId}`)
            .not.toBeNaN();
        return total;
    }

    /** pricingKey bắt buộc cho bước EXCHANGE nên dùng expect cứng */
    selectPricingKey(pnrNumber: string, data: MODELS.PricingExchangeIssueBookingResponse): string {
        const pricingKey = data.pricingKey?.trim();
        expect(pricingKey, `${bookingTag(pnrNumber)}: exchange pricing returned no pricingKey`).toBeTruthy();
        return pricingKey!;
    }
}
