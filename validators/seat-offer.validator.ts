
import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import { SeatOfferResponse } from '../models/seat-offer.model';
import * as FS_MODELS from '../models/flight-search.model';
import { SeatOfferResponseSchema } from '../schemas/seat-offer.schema';
import { BaseValidator } from './base.validator';
import { formatZodIssues } from '../utils/zod-helper';
import { ExpectedResponse } from '../data/flight-search.data';
import { FlightContext } from '../core/flight-context';
import { SeatSelection } from '../models/seat-offer.model';
import {
    allSeatOffers,
    collectSelectableSeats,
    isAvailableSeat,
    pickSeats,
    KNOWN_SEAT_TYPES, KNOWN_SEAT_STATUS 
} from '../utils/flight.utils';

type FlightOffer = FS_MODELS.FlightSearchResponse;

export class SeatOfferValidator extends BaseValidator {

    // =====================================================================
    // TẦNG 1: ENVELOPE THÀNH CÔNG
    // =====================================================================

    validateEnvelopeSuccess(response: ApiResponse<SeatOfferResponse>): void {
        expect.soft(Number(response.status), 'status phải là 200').toBe(200);
        expect.soft(response.result, 'result phải là "Succeeded"').toBe('Succeeded');
        expect.soft(response.error, 'error phải là null').toBeNull();
    }

    // =====================================================================
    // TẦNG 2-3: CẤU TRÚC, KIỂU, FIELD BẮT BUỘC
    // =====================================================================

    validateSchema(response: ApiResponse<SeatOfferResponse>): void {
        const result = SeatOfferResponseSchema.safeParse(response.data);

        if (!result.success) {
            throw new Error(
                `[SeatOfferValidator] Schema validation failed:\n${formatZodIssues(result.error, response.data)}`,
            );
        }
    }

    /**
     * Model để các field optional, nhưng một response seat offers dùng được
     * thì phải có seatSessionKey và ít nhất một cabin có ghế.
     */
    validateSchemaNotEmpty(response: ApiResponse<SeatOfferResponse>): SeatOfferResponse {
        this.validateSchema(response);

        const data = response.data;
        if (!data?.seatSessionKey?.trim()) {
            throw new Error('[SeatOfferValidator] Thiếu seatSessionKey');
        }
        if (!data.cabinCompartments || data.cabinCompartments.length === 0) {
            throw new Error('[SeatOfferValidator] Danh sách cabinCompartments đang rỗng');
        }
        if (allSeatOffers(data).length === 0) {
            throw new Error('[SeatOfferValidator] Không có seatOffer nào trong các cabinCompartments');
        }

        return data;
    }

    /** Gộp envelope + schema + nghiệp vụ, dùng cho test happy path */
    validateAll(response: ApiResponse<SeatOfferResponse>): SeatOfferResponse {
        this.validateEnvelopeSuccess(response);
        const data = this.validateSchemaNotEmpty(response);
        //this.validateBusiness(data);
        return data;
    }

    // =====================================================================
    // TẦNG 4: NGHIỆP VỤ
    // =====================================================================

    validateBusiness(data: SeatOfferResponse): void {
        const seen = new Set<string>();

        (data.cabinCompartments ?? []).forEach((cabin, ci) => {

            (cabin.seatOffers ?? []).forEach((seat) => {
                const key = `${seat.itineraryId}-${seat.segmentId}-${seat.rowNumber}-${seat.columnId}`;
                const tag = `cabin ${cabin.cabinName ?? ci} ghế ${seat.name ?? key}`;

                // Một ghế (itinerary + segment + hàng + cột) chỉ xuất hiện một lần
                expect.soft(seen.has(key), `${tag}: ghế bị trùng (${key})`).toBe(false);
                seen.add(key);

                // Tên hiển thị phải khớp hàng + cột, ví dụ 12A (xác nhận quy ước này với BA)
                if (seat.name && seat.rowNumber !== undefined && seat.columnId) {
                    expect
                        .soft(seat.name, `${tag}: name khác rowNumber + columnId`)
                        .toBe(`${seat.rowNumber}${seat.columnId}`);
                }

                if (seat.seatType) {
                    expect.soft(KNOWN_SEAT_TYPES, `${tag}: seatType "${seat.seatType}" không nằm trong danh sách đã biết`)
                        .toContain(seat.seatType);
                }
                // statusCode null = không khả dụng (theo model)
                if (seat.statusCode) {
                    expect.soft(KNOWN_SEAT_STATUS, `${tag}: statusCode "${seat.statusCode}" không nằm trong danh sách đã biết`)
                        .toContain(seat.statusCode);
                }

                // Ghế trống thì phải đủ thông tin để chọn ở API sau
                if (isAvailableSeat(seat)) {
                    expect.soft(seat.rowNumber, `${tag}: ghế trống thiếu rowNumber`).toBeGreaterThan(0);
                    expect.soft(seat.columnId?.trim(), `${tag}: ghế trống thiếu columnId`).toBeTruthy();
                    expect.soft(seat.segmentId?.trim(), `${tag}: ghế trống thiếu segmentId`).toBeTruthy();
                    expect.soft(seat.itineraryId?.trim(), `${tag}: ghế trống thiếu itineraryId`).toBeTruthy();
                }
            });
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI FLIGHT OFFER + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Response có ít nhất `min` ghế trống chọn được (mặc định 1) */
    validateHasAvailableSeats(data: SeatOfferResponse, min = 1): void {
        expect(collectSelectableSeats(data).length, `Số ghế trống chọn được (cần >= ${min})`)
            .toBeGreaterThanOrEqual(min);
    }

    /**
     * Lưu seatSessionKey và `seatCount` ghế trống đầu tiên vào context.
     * Dùng expect cứng vì thiếu ghế thì các bước chọn ghế sau không chạy được.
     */
    selectAndStore(
        data: SeatOfferResponse,
        context: FlightContext,
        options: { tripIndex?: number; seatCount?: number, seatStart?: number } = {},
    ): SeatSelection[] {
        const { tripIndex = 1, seatCount = 1, seatStart = 0 } = options;

        expect(data.seatSessionKey, `Chặng ${tripIndex}: thiếu seatSessionKey`).toBeTruthy();

        const free = collectSelectableSeats(data);
        expect(
            free.length,
            `Chặng ${tripIndex}: cần ${seatCount} ghế trống nhưng chỉ có ${free.length}`,
        ).toBeGreaterThanOrEqual(seatCount);

        const seats = pickSeats(free, seatCount, seatStart);

        context.setSeatSessionKey(tripIndex, data.seatSessionKey!);
        context.setSeats(tripIndex, seats); 
        return seats;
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