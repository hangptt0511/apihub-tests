// schemas/seat-offer.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish(); // hoặc import helper của bạn

/** Một ghế: chỉ kiểm trên ghế đã chọn (SeatOfferValidator.selectAndStore) */
export const SeatOfferSchema = z.object({
    price: optional(z.object({}).passthrough()),   // thay bằng PriceSchema nếu có
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    rowNumber: optional(z.number().int()),
    columnId: optional(z.string()),
    seatType: optional(z.string()),
    statusCode: optional(z.string()),
    name: optional(z.string()),
    description: optional(z.string()),
});

const CabinCompartmentSchema = z.object({
    cabinName: optional(z.string()),
    // Không kiểm từng ghế: sơ đồ có rất nhiều ghế không chọn, ghế đã chọn kiểm bằng SeatOfferSchema
    seatOffers: optional(z.array(z.unknown())),
});

export const SeatOfferResponseSchema = z.object({
    seatSessionKey: optional(z.string()),
    cabinCompartments: optional(z.array(CabinCompartmentSchema)),
});