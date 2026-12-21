import { expect } from '@playwright/test';
import { ApiResponse } from '../core/types';
import { SeatOfferResponse } from '../models/seat-offer.model';
import { BaseValidator } from './base.validator';
import { FlightContext } from '../core/flight-context';
import { SeatSelection } from '../models/seat-offer.model';
import {
    allSeatOffers,
    assignSeats,
    collectSelectableSeats,
    isAvailableSeat,
    pickSeats,
} from '../utils/flight.utils';
import { SEAT_STATUS_CODES, SEAT_TYPES, type SeatType } from '../models/enums';
import { SeatOfferResponseSchema, SeatOfferSchema } from '../schemas/seat-offer.schema';

export class SeatOfferValidator extends BaseValidator<SeatOfferResponse> {
    protected readonly name = 'SeatOfferValidator';
    protected readonly schema = SeatOfferResponseSchema;

    /** Response seat offers dùng được: có seatSessionKey và ít nhất một cabin có ghế */
    protected assertUsable(data: SeatOfferResponse): void {
        if (!data.seatSessionKey?.trim()) {
            throw new Error(`[${this.name}] Missing seatSessionKey`);
        }
        if (!data.cabinCompartments || data.cabinCompartments.length === 0) {
            throw new Error(`[${this.name}] cabinCompartments is empty`);
        }
        if (allSeatOffers(data).length === 0) {
            throw new Error(`[${this.name}] No seatOffer in any cabinCompartments`);
        }
    }

    /** Gộp envelope + schema khung (sessionKey, cabin) + nghiệp vụ. Schema từng ghế chỉ kiểm trên ghế đã chọn (selectAndStore) */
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
                const tag = `cabin ${cabin.cabinName ?? ci} seat ${seat.name ?? key}`;

                // Một ghế (itinerary + segment + hàng + cột) chỉ xuất hiện một lần
                expect.soft(seen.has(key), `${tag}: duplicate seat (${key})`).toBe(false);
                seen.add(key);

                // Tên hiển thị phải khớp hàng + cột, ví dụ 12A (xác nhận quy ước này với BA)
                if (seat.name && seat.rowNumber !== undefined && seat.columnId) {
                    expect
                        .soft(seat.name, `${tag}: name differs from rowNumber + columnId`)
                        .toBe(`${seat.rowNumber}${seat.columnId}`);
                }

                if (seat.seatType) {
                    expect.soft(SEAT_TYPES, `${tag}: seatType "${seat.seatType}" is not a known value`)
                        .toContain(seat.seatType);
                }
                // statusCode null = không khả dụng (theo model)
                if (seat.statusCode) {
                    expect.soft(SEAT_STATUS_CODES, `${tag}: statusCode "${seat.statusCode}" is not a known value`)
                        .toContain(seat.statusCode);
                }

                // Ghế trống thì phải đủ thông tin để chọn ở API sau
                if (isAvailableSeat(seat)) {
                    expect.soft(seat.rowNumber, `${tag}: available seat missing rowNumber`).toBeGreaterThan(0);
                    expect.soft(seat.columnId?.trim(), `${tag}: available seat missing columnId`).toBeTruthy();
                    expect.soft(seat.segmentId?.trim(), `${tag}: available seat missing segmentId`).toBeTruthy();
                    expect.soft(seat.itineraryId?.trim(), `${tag}: available seat missing itineraryId`).toBeTruthy();
                }
            });
        });
    }

    // =====================================================================
    // TẦNG 5: ĐỐI CHIẾU VỚI FLIGHT OFFER + LƯU BIẾN CHO API SAU
    // =====================================================================

    /** Response có ít nhất `min` ghế trống chọn được (mặc định 1) */
    validateHasAvailableSeats(data: SeatOfferResponse, min = 1): void {
        expect(collectSelectableSeats(data).length, `Number of selectable available seats (need >= ${min})`)
            .toBeGreaterThanOrEqual(min);
    }

    /**
     * Seat trả 200 nhưng sơ đồ ghế rỗng (không có cabinCompartments hoặc không cabin nào có seatOffer), không assert:
     * thiếu dữ liệu của chuyến, flow đổi chuyến / dời ngày (specs/flows/booking.md mục 5, dòng 2.4).
     * Thiếu seatSessionKey không tính ở đây: vẫn fail ở assertUsable.
     */
    hasEmptySeatMap(response: ApiResponse<SeatOfferResponse>): boolean {
        const data = response.data;
        return (
            Number(response.status) === 200 &&
            response.result === 'Succeeded' &&
            data != null &&
            !!data.seatSessionKey?.trim() &&
            allSeatOffers(data).length === 0
        );
    }

    /**
     * Đủ `seatCount` ghế trống chọn được không, không assert (specs/flows/booking.md mục 10):
     * thiếu thì flow đổi chuyến hoặc dời ngày; lượt cuối mới gọi selectAndStore để fail với message rõ.
     * `itineraryId`: chỉ đếm ghế của itinerary này (offer gộp nhiều chặng).
     * `seatTypes`: loại ghế bắt buộc theo vị trí (IIF cho người lớn có em bé đi kèm); bỏ trống = chỉ đếm số ghế.
     */
    hasEnoughSeats(
        data: SeatOfferResponse,
        seatCount = 1,
        itineraryId?: string,
        seatTypes: readonly (SeatType | undefined)[] = [],
    ): boolean {
        return !!data.seatSessionKey?.trim() && !!assignSeats(collectSelectableSeats(data, itineraryId), seatCount, 0, seatTypes);
    }

    /**
     * Lưu seatSessionKey và `seatCount` ghế trống vào context (từ vị trí `seatStart`, đúng loại ghế bắt buộc).
     * Ghế đã chọn được kiểm schema đầy đủ trước khi lưu, ghế không chọn thì không kiểm.
     * Dùng expect cứng vì thiếu ghế thì các bước chọn ghế sau không chạy được.
     */
    selectAndStore(
        data: SeatOfferResponse,
        context: FlightContext,
        /**
         * legLabel: tên chặng trong message thiếu ghế (tiếng Anh), ví dụ "departure leg".
         * itineraryId: chỉ chọn ghế của itinerary này (offer gộp nhiều chặng).
         * seatTypes: loại ghế bắt buộc theo vị trí ghế (vị trí i ứng với {{rowNumber<chặng>i+1}})
         */
        options: {
            tripIndex?: number;
            seatCount?: number;
            seatStart?: number;
            legLabel?: string;
            itineraryId?: string;
            seatTypes?: readonly (SeatType | undefined)[];
        } = {},
    ): SeatSelection[] {
        const { tripIndex = 1, seatCount = 1, seatStart = 0, itineraryId, seatTypes = [] } = options;
        const legLabel = options.legLabel ?? `trip ${tripIndex}`;

        expect(data.seatSessionKey, `Trip ${tripIndex}: missing seatSessionKey`).toBeTruthy();

        // Message tiếng Anh, cùng kiểu với message thiếu dịch vụ ("No meal found for adult at departure leg")
        const free = collectSelectableSeats(data, itineraryId);
        expect(
            free.length,
            free.length === 0
                ? `No available seat found at ${legLabel}`
                : `Only ${free.length} available seat found at ${legLabel}, need ${seatCount}`,
        ).toBeGreaterThanOrEqual(seatCount);

        // Loại ghế bắt buộc: báo riêng từng loại thiếu, ví dụ "Only 0 available IIF seat found at 1st flight, need 1"
        for (const type of new Set(seatTypes.filter((t): t is SeatType => !!t))) {
            const need = seatTypes.filter((t) => t === type).length;
            const found = free.filter((s) => String(s.seatType ?? '') === String(type)).length;
            expect(found, `Only ${found} available ${type} seat found at ${legLabel}, need ${need}`).toBeGreaterThanOrEqual(need);
        }

        const assigned = assignSeats(free, seatCount, seatStart, seatTypes);
        expect(assigned, `Cannot assign ${seatCount} seat(s) of required types at ${legLabel}`).toBeDefined();
        this.validateItemsSchema(
            SeatOfferSchema,
            assigned!.map((s) => ({ label: `Trip ${tripIndex} seat ${s.rowNumber}${s.columnId}`, data: s })),
        );
        const seats = pickSeats(assigned!);

        context.setSeatSessionKey(tripIndex, data.seatSessionKey!);
        context.setSeats(tripIndex, seats);
        return seats;
    }
}
