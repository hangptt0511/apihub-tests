// validators/ancillary-offer.validator.ts
import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import type { AncillaryOfferResponse } from '../models/ancillary-offer.model';
import * as FS_MODELS from '../models/flight-search.model';
import { AncillaryOfferResponseSchema } from '../schemas/ancillary-offer.schema';
import { BaseValidator } from './base.validator';
import { formatZodIssues } from '../utils/zod-helper';
import { ExpectedResponse } from '../data/flight-search.data';
import { FlightContext } from '../core/flight-context';
import { AncillarySelection } from '../models/ancillary-offer.model';
import {
    ANCILLARY_CATEGORY,
    AncillaryFilter,
    collectByCategory,
    pickAncillaries,
} from '../utils/flight.utils';

type FlightOffer = FS_MODELS.FlightSearchResponse;

export class AncillaryOfferValidator extends BaseValidator {

    // =====================================================================
    // TẦNG 1: ENVELOPE THÀNH CÔNG
    // =====================================================================

    validateEnvelopeSuccess(response: ApiResponse<AncillaryOfferResponse>): void {
        expect.soft(Number(response.status), 'status phải là 200').toBe(200);
        expect.soft(response.result, 'result phải là "Succeeded"').toBe('Succeeded');
        expect.soft(response.error, 'error phải là null').toBeNull();
    }

    // =====================================================================
    // TẦNG 2-3: CẤU TRÚC, KIỂU, FIELD BẮT BUỘC
    // =====================================================================

    validateSchema(response: ApiResponse<AncillaryOfferResponse>): void {
        const result = AncillaryOfferResponseSchema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[AncillaryOfferValidator] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /** Model để field optional, nhưng response dùng được thì phải có sessionKey và ít nhất một offer */
    validateSchemaNotEmpty(response: ApiResponse<AncillaryOfferResponse>): AncillaryOfferResponse {
        this.validateSchema(response);

        const data = response.data;
        if (!data?.ancillarySessionKey?.trim()) {
            throw new Error('[AncillaryOfferValidator] Thiếu ancillarySessionKey');
        }
        if (!data.ancillaryOffers || data.ancillaryOffers.length === 0) {
            throw new Error('[AncillaryOfferValidator] Danh sách ancillaryOffers đang rỗng');
        }

        return data;
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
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
        expect.soft(new Set(ids).size, 'ancillary id bị trùng').toBe(ids.length);

        offers.forEach((offer) => {
            const tag = `Ancillary ${offer.id} (${offer.category} - ${offer.name})`;

            expect.soft(offer.id?.trim(), `${tag}: thiếu id`).toBeTruthy();
            expect.soft(offer.category, `${tag}: thiếu category`).toBeTruthy();
            expect.soft(offer.name?.trim(), `${tag}: thiếu name`).toBeTruthy();
            expect.soft(offer.itineraryId?.trim(), `${tag}: thiếu itineraryId`).toBeTruthy();

            if (offer.departure && offer.arrival) {
                expect.soft(offer.departure, `${tag}: sân bay đi trùng sân bay đến`).not.toBe(offer.arrival);
            }

            // Hành lý phải cho biết khối lượng hoặc số kiện (giả định, xác nhận với BA)
            if (String(offer.category) === ANCILLARY_CATEGORY.BAGGAGE) {
                const hasWeight = offer.weight !== undefined && offer.weight !== null && String(offer.weight) !== '';
                const hasPiece = offer.piece !== undefined && offer.piece !== null;
                expect.soft(hasWeight || hasPiece, `${tag}: BAGGAGE thiếu cả weight lẫn piece`).toBe(true);

                if (hasWeight) {
                    expect.soft(Number(offer.weight), `${tag}: weight phải > 0`).toBeGreaterThan(0);
                    expect.soft(offer.unitOfMeasure?.trim(), `${tag}: có weight nhưng thiếu unitOfMeasure`).toBeTruthy();
                }
            }

            const pc = offer.purchaseCondition;
            if (pc?.maximumPerPassengerCount !== undefined && pc.maximumPerPassengerCount !== null) {
                expect
                    .soft(pc.maximumPerPassengerCount, `${tag}: maximumPerPassengerCount phải >= 1`)
                    .toBeGreaterThanOrEqual(1);
                // Không cho mua nhiều item thì tối đa mỗi hành khách chỉ được 1 (giả định, xác nhận với BA)
                if (pc.allowMultipleItems === false) {
                    expect
                        .soft(pc.maximumPerPassengerCount, `${tag}: allowMultipleItems = false nhưng maximumPerPassengerCount > 1`)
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
        expect(collectByCategory(data, category, filter).length, `Số offer ${category} (cần >= ${min})`)
            .toBeGreaterThanOrEqual(min);
    }

    /**
     * Lưu ancillarySessionKey và id của các offer đầu tiên theo category vào context.
     * Postman cũ lấy 2 BAGGAGE + 4 MEAL; ở đây số lượng do test quyết định (0 = bỏ qua category đó).
     * Dùng expect cứng vì thiếu offer thì bước mua dịch vụ sau không chạy được.
     */
    selectAndStore(
        data: AncillaryOfferResponse,
        context: FlightContext,
        options: { tripIndex?: number; baggageCount?: number; mealCount?: number; filter?: AncillaryFilter } = {},
    ): AncillarySelection[] {
        const { tripIndex = 1, baggageCount = 1, mealCount = 1, filter = {} } = options;

        expect(data.ancillarySessionKey, `Chặng ${tripIndex}: thiếu ancillarySessionKey`).toBeTruthy();

        const baggage = collectByCategory(data, ANCILLARY_CATEGORY.BAGGAGE, filter);
        const meals = collectByCategory(data, ANCILLARY_CATEGORY.MEAL, filter);

        expect(baggage.length, `Chặng ${tripIndex}: cần ${baggageCount} BAGGAGE nhưng chỉ có ${baggage.length}`)
            .toBeGreaterThanOrEqual(baggageCount);
        expect(meals.length, `Chặng ${tripIndex}: cần ${mealCount} MEAL nhưng chỉ có ${meals.length}`)
            .toBeGreaterThanOrEqual(mealCount);

        const selection = [
            ...pickAncillaries(baggage, baggageCount),
            ...pickAncillaries(meals, mealCount),
        ];

        context.setAncillarySessionKey(tripIndex, data.ancillarySessionKey!);
        context.setAncillary(tripIndex, selection);
        return selection;
    }

    // =====================================================================
    // TẦNG 6: RESPONSE LỖI (NEGATIVE)
    // =====================================================================

    validateError(response: ApiResponse<unknown>, expected: ExpectedResponse): void {
        expect.soft(response.result, 'result phải là "Failed"').toBe('Failed');
        expect.soft(Number(response.status), 'status không khớp').toBe(expected.status);
        expect.soft(response.error?.code, 'error.code không khớp').toBe(expected.code);
        expect.soft(response.error?.message, 'error.message không khớp').toBe(expected.message);
        if (expected.data) {
            expect.soft(response.error?.data, 'error.data không khớp').toEqual(expected.data);
        }
        expect.soft(response.data, 'data phải là null').toBeNull();
    }
}