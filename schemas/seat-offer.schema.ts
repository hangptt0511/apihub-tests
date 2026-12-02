// schemas/seat-offer.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish(); // hoặc import helper của bạn

const SeatOfferSchema = z.object({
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
    seatOffers: optional(z.array(SeatOfferSchema)),
});

export const SeatOfferResponseSchema = z.object({
    seatSessionKey: optional(z.string()),
    cabinCompartments: optional(z.array(CabinCompartmentSchema)),
});