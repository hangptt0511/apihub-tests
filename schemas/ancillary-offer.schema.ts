// schemas/ancillary-offer.schema.ts
import { z } from 'zod';
// import { PriceSchema } from './confirm-price.schema';   // nếu đã có thì dùng

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

const PurchaseConditionSchema = z.object({
    allowMultipleItems: optional(z.boolean()),
    maximumPerPassengerCount: optional(z.number().int()),
});

/** Một dịch vụ: chỉ kiểm trên dịch vụ đã chọn (AncillaryOfferValidator.validateSelectedSchema) */
export const AncillaryOfferSchema = z.object({
    id: optional(z.string()),
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    category: optional(z.string()),        // AncillaryCategory: dùng string, không dùng nativeEnum
    name: optional(z.string()),
    description: optional(z.string()),
    travelerType: optional(z.string()),    // TravelerType tương tự
    price: optional(z.object({}).passthrough()),   // thay bằng PriceSchema nếu có
    departure: optional(z.string()),
    arrival: optional(z.string()),
    unitOfMeasure: optional(z.string()),
    weight: optional(z.union([z.string(), z.number()])),
    piece: optional(z.string()),
    freeText: optional(z.string()),
    quantityRequired: optional(z.boolean()),
    purchaseCondition: optional(PurchaseConditionSchema),
});

export const AncillaryOfferResponseSchema = z.object({
    ancillarySessionKey: optional(z.string()),
    // Không kiểm từng dịch vụ: dịch vụ đã chọn kiểm bằng AncillaryOfferSchema
    ancillaryOffers: optional(z.array(z.unknown())),
});