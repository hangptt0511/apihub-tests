// schemas/confirm-price.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

// taxes: model ghi number, nhưng response search từng là mảng {amount}. Cho phép cả hai, chỉnh lại khi biết chắc
const PriceSchema = z.object({
    currency: optional(z.string()),
    total: optional(z.number()),
    base: optional(z.number()),
    taxes: optional(z.union([z.number(), z.array(z.object({ amount: z.number() }).passthrough())])),
    serviceFee: optional(z.number()),
    commission: optional(z.number()),
    discount: optional(z.number()),
}).passthrough();

const ItinerarySchema = z.object({
    id: optional(z.string()),
    duration: optional(z.string()),
    segments: optional(z.array(z.object({}).passthrough())),
}).passthrough();

const FareDetailsBySegmentSchema = z.object({
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    cabin: optional(z.string()),
    fareBasis: optional(z.string()),
    fareClassCode: optional(z.string()),
    fareClass: optional(z.string()),
}).passthrough();

const FareSchema = z.object({
    travelerId: optional(z.string()),
    travelerType: optional(z.string()),     // dùng string, không dùng nativeEnum (tránh lỗi như SeatType)
    price: optional(PriceSchema),
    fareDetailsBySegment: optional(z.union([FareDetailsBySegmentSchema, z.array(FareDetailsBySegmentSchema)])),
}).passthrough();

const SeatSchema = z.object({
    price: optional(PriceSchema),
    name: optional(z.string()),
    rowNumber: optional(z.number().int()),
    columnId: optional(z.string()),
    cabinName: optional(z.string()),
    description: optional(z.string()),
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    travelerId: optional(z.string()),
}).passthrough();

const AncillarySchema = z.object({
    price: optional(PriceSchema),
    name: optional(z.string()),
    category: optional(z.string()),
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    travelerId: optional(z.string()),
}).passthrough();

const FlightInfoSchema = z.object({
    tripType: optional(z.string()),
    itineraries: optional(z.array(ItinerarySchema)),
    currency: optional(z.string()),
    totalPrice: optional(z.number()),
    validatingAirlineCodes: optional(z.array(z.string())),
    selectedValidatingAirlineCode: optional(z.string()),
    privateFare: optional(z.boolean()),
    fares: optional(z.array(FareSchema)),
    seatClass: optional(z.string()),
    seats: optional(z.array(SeatSchema)),
    ancillaries: optional(z.array(AncillarySchema)),
    isNdc: optional(z.boolean()),
}).passthrough();

const QuotationSchema = z.object({
    errorCode: optional(z.number()),
    errorKey: optional(z.string()),
    sessionKey: optional(z.string()),
    message: optional(z.string()),
    flightInfo: optional(FlightInfoSchema),
    splitBookingReason: optional(z.string()),
}).passthrough();

export const ConfirmPriceResponseSchema = z.array(QuotationSchema);