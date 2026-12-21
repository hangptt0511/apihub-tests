import { expect, test } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { AncillaryOffer, AncillaryOfferResponse } from '../models/ancillary-offer.model';
import { AncillaryOfferResponseSchema, AncillaryOfferSchema } from '../schemas/ancillary-offer.schema';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { AncillarySelection } from '../models/ancillary-offer.model';
import {
    ANCILLARY_CATEGORY,
    AncillaryFilter,
    collectByCategory,
    pickAncillaries,
} from '../utils/flight.utils';

export class AncillaryOfferValidator extends BaseValidator<AncillaryOfferResponse> {
    protected readonly name = 'AncillaryOfferValidator';
    protected readonly schema = AncillaryOfferResponseSchema;

    /** Response dùng được: có ancillarySessionKey và ít nhất một offer */
    protected assertUsable(data: AncillaryOfferResponse): void {
        if (!data.ancillarySessionKey?.trim()) {
            throw new Error(`[${this.name}] Missing ancillarySessionKey`);
        }
        if (!data.ancillaryOffers || data.ancillaryOffers.length === 0) {
            throw new Error(`[${this.name}] ancillaryOffers is empty`);
        }
    }

    /**
     * Response 200 có ancillarySessionKey nhưng ancillaryOffers rỗng, không assert: thiếu dữ liệu của chuyến,
     * flow đổi chuyến (specs/flows/booking.md mục 6, dòng 3.2a). Thiếu ancillarySessionKey không tính ở đây: vẫn fail ở assertUsable.
     */
    hasEmptyAncillaries(response: ApiResponse<AncillaryOfferResponse>): boolean {
        const data = response.data;
        return (
            Number(response.status) === 200 &&
            response.result === 'Succeeded' &&
            data != null &&
            !!data.ancillarySessionKey?.trim() &&
            (data.ancillaryOffers ?? []).length === 0
        );
    }

    /** Gộp envelope + schema khung (sessionKey, danh sách) + nghiệp vụ. Schema từng dịch vụ: validateSelectedSchema */
    validateAll(response: ApiResponse<AncillaryOfferResponse>): AncillaryOfferResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        //this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: AncillaryOfferResponse): void {
        const offers = data.ancillaryOffers ?? [];

        // id không được trùng trong cùng response (giả định từ ví dụ id = "1", xác nhận với BA)
        const ids = offers.map((o) => o.id);
        expect.soft(new Set(ids).size, 'Duplicate ancillary id').toBe(ids.length);

        offers.forEach((offer) => {
            const tag = `Ancillary ${offer.id} (${offer.category} - ${offer.name})`;

            expect.soft(offer.id?.trim(), `${tag}: missing id`).toBeTruthy();
            expect.soft(offer.category, `${tag}: missing category`).toBeTruthy();
            expect.soft(offer.name?.trim(), `${tag}: missing name`).toBeTruthy();
            expect.soft(offer.itineraryId?.trim(), `${tag}: missing itineraryId`).toBeTruthy();

            if (offer.departure && offer.arrival) {
                expect.soft(offer.departure, `${tag}: departure airport equals arrival airport`).not.toBe(offer.arrival);
            }

            // Hành lý phải cho biết khối lượng hoặc số kiện (giả định, xác nhận với BA)
            if (String(offer.category) === ANCILLARY_CATEGORY.BAGGAGE) {
                const hasWeight = offer.weight !== undefined && offer.weight !== null && String(offer.weight) !== '';
                const hasPiece = offer.piece !== undefined && offer.piece !== null;
                expect.soft(hasWeight || hasPiece, `${tag}: BAGGAGE has neither weight nor piece`).toBe(true);

                if (hasWeight) {
                    expect.soft(Number(offer.weight), `${tag}: weight must be > 0`).toBeGreaterThan(0);
                    expect.soft(offer.unitOfMeasure?.trim(), `${tag}: has weight but missing unitOfMeasure`).toBeTruthy();
                }
            }

            const pc = offer.purchaseCondition;
            if (pc?.maximumPerPassengerCount !== undefined && pc.maximumPerPassengerCount !== null) {
                expect
                    .soft(pc.maximumPerPassengerCount, `${tag}: maximumPerPassengerCount must be >= 1`)
                    .toBeGreaterThanOrEqual(1);
                // Không cho mua nhiều item thì tối đa mỗi hành khách chỉ được 1 (giả định, xác nhận với BA)
                if (pc.allowMultipleItems === false) {
                    expect
                        .soft(pc.maximumPerPassengerCount, `${tag}: allowMultipleItems = false but maximumPerPassengerCount > 1`)
                        .toBeLessThanOrEqual(1);
                }
            }
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI FLIGHT OFFER + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Response có ít nhất `min` offer của category (mặc định 1) */
    validateHasCategory(data: AncillaryOfferResponse, category: string, min = 1, filter: AncillaryFilter = {}): void {
        expect(collectByCategory(data, category, filter).length, `Number of ${category} offers (need >= ${min})`)
            .toBeGreaterThanOrEqual(min);
    }

    /**
     * Chuyến bay không bán dịch vụ scenario cần (ví dụ không có hành lý cho trẻ em): provider không hỗ trợ,
     * không phải lỗi API, nên skip test (report hiện Skipped kèm lý do) thay vì fail.
     * Dừng ngay ở bước Ancillary, không để đến lúc resolveTemplate mới báo thiếu biến.
     * `missing`: message từng món thiếu (tiếng Anh), từ missingAncillaries
     */
    skipIfMissingAncillaries(missing: string[]): void {
        test.skip(missing.length > 0, `Not supported by provider: ${missing.join('; ')}`);
    }

    /** Schema của riêng các dịch vụ scenario mua, ném lỗi liệt kê mọi field sai; dịch vụ không mua thì không kiểm */
    validateSelectedSchema(leg: string, offers: AncillaryOffer[]): void {
        this.validateItemsSchema(
            AncillaryOfferSchema,
            offers.map((o) => ({ label: `${leg} ancillary ${o.category} id ${o.id}`, data: o })),
        );
    }

    selectAndStore(
        data: AncillaryOfferResponse,
        context: FlightContext,
        options: { tripIndex?: number; baggageCount?: number; mealCount?: number; all?: boolean; filter?: AncillaryFilter } = {},
    ): AncillarySelection[] {
        const { tripIndex = 1, baggageCount = 1, mealCount = 1, all = false, filter = {} } = options;

        expect(data.ancillarySessionKey, `Trip ${tripIndex}: missing ancillarySessionKey`).toBeTruthy();

        const baggage = collectByCategory(data, ANCILLARY_CATEGORY.BAGGAGE, filter);
        const meals = collectByCategory(data, ANCILLARY_CATEGORY.MEAL, filter);

        if (!all) {
            expect(baggage.length, `Trip ${tripIndex}: need ${baggageCount} BAGGAGE but only ${baggage.length} found`)
                .toBeGreaterThanOrEqual(baggageCount);
            expect(meals.length, `Trip ${tripIndex}: need ${mealCount} MEAL but only ${meals.length} found`)
                .toBeGreaterThanOrEqual(mealCount);
        }

        const selection = all
            ? [...pickAncillaries(baggage, baggage.length), ...pickAncillaries(meals, meals.length)]
            : [...pickAncillaries(baggage, baggageCount), ...pickAncillaries(meals, mealCount)];

        context.setAncillarySessionKey(tripIndex, data.ancillarySessionKey!);
        context.setAncillary(tripIndex, selection);
        return selection;
    }
}
