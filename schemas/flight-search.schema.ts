import { z } from 'zod';
import { AncillaryInclusion, Cabin, CalculationType, SeatClass, TravelerType } from '../models/enums';

/** "YYYY-MM-DD HH:mm:ss", ví dụ "2026-12-28 10:30:00" */
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

const localDateTime = z
    .string()
    .regex(LOCAL_DATE_TIME, 'Phải có định dạng YYYY-MM-DD HH:mm:ss')
    .refine((s) => !Number.isNaN(Date.parse(s.replace(' ', 'T'))), 'Ngày giờ không hợp lệ (ví dụ tháng 13, ngày 32)');

/**
 * Field không bắt buộc: chấp nhận cả thiếu field lẫn giá trị null
 * (nhiều backend trả null thay vì bỏ field).
 */
const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

const AirportInfoSchema = z.object({
    iataCode: z.string().length(3),
    //at: localDateTime, Tùy theo hãng bay, có hãng trả về "2026-12-28 10:30:00", có hãng trả về "2026-12-28T10:30:00"
    terminal: optional(z.string()),
});

const AircraftSchema = z.object({
    code: z.string().min(1),
});

const StopSchema = z.object({
    iataCode: z.string(),
    duration: z.string(),
    arrivalAt: z.string(),
    departureAt: z.string(),
});

const OperatingInfoSchema = z.object({
    carrierCode: z.string().min(1),
});

const SegmentSchema = z.object({
    id: z.string(),
    itineraryId: z.string(),
    departure: AirportInfoSchema,
    arrival: AirportInfoSchema,
    carrierCode: z.string(),
    flightNumber: z.string(),
    aircraft: AircraftSchema,
    numberOfStops: z.number().int().min(0),
    stops: optional(z.array(StopSchema)),
    operating: OperatingInfoSchema,
    duration: z.string().regex(/^PT(\d+H)?(\d+M)?$/, 'duration phải theo ISO 8601, ví dụ PT2H15M'),
    segmentStatus: optional(z.string()),
});

const ItinerarySchema = z.object({
    id: z.string(),
    segments: z.array(SegmentSchema).min(1),
    numberOfStops: z.number().int().min(0),
    duration: z.string().regex(/^PT(\d+H)?(\d+M)?$/, 'duration phải theo ISO 8601, ví dụ PT2H15M'),
});

const TaxSchema = z.object({
    code: z.string(),
    amount: z.number().min(0),
    description: optional(z.string()),
});

const AirlineCommissionSchema = z.object({
    commissionCode: optional(z.string()),
    value: z.number(),
    currency: z.string(),
    calculationType: z.enum(CalculationType),
});

const PriceSchema = z.object({
    currency: z.string().length(3),
    total: z.number().min(0),
    base: z.number().min(0),
    commission: z.number(),
    serviceFee: z.number(),
    discount: z.number().min(0),
    airlineCommission: AirlineCommissionSchema,
    taxes: z.array(TaxSchema),
});

const BaggageInfoSchema = z.object({
    baggageCode: optional(z.string()),
    quantity: z.number().int().min(0),
    weight: optional(z.number()),
    weightUnit: z.string().min(1),
    details: optional(z.string()),
    freeText: optional(z.string()),
});

const AncillaryServiceSchema = z.object({
    id: z.string(),
    category: z.string(),
    name: z.string(),
    inclusion: z.enum(AncillaryInclusion),
    description: optional(z.string()),
});

const FareDetailsBySegmentSchema = z.object({
    itineraryId: z.string(),
    segmentId: z.string(),
    cabin: z.enum(Cabin),
    fareBasis: z.string(),
    fareClassCode: z.string(),
    fareClass: z.string(),
    privateFare: z.boolean(),
    includedCheckedBags: optional(BaggageInfoSchema),
    carryOnBags: optional(BaggageInfoSchema),
    ancillaryServices: optional(z.array(AncillaryServiceSchema)),
    specialTravelerType: optional(z.string()),
    secondIncludedCheckedBags: optional(BaggageInfoSchema),
});

const FareSchema = z.object({
    travelerId: z.string(),
    travelerType: optional(z.enum(TravelerType)),
    price: PriceSchema,
    fareDetailsBySegment: z.array(FareDetailsBySegmentSchema).min(1),
    specialTravelerType: optional(z.string()),
});

const FareOptionSchema = z.object({
    fareOptionId: z.string().min(1),
    payNowRequired: z.boolean(),
    fareType: optional(z.string()),
    currency: z.string().length(3),
    totalPrice: z.number().min(0),
    fares: z.array(FareSchema).min(1),
    availability: z.number().int().min(0),
    isPayNowRequired: optional(z.boolean()),
});

export const FlightOfferSchema = z.object({
    sessionKey: z.string().min(1),
    flightOfferId: z.string().min(1),
    itineraries: z.array(ItinerarySchema).min(1),
    validatingAirlineCodes: z.array(z.string()).min(1),
    fareOptions: z.array(FareOptionSchema).min(1),
    selectedValidatingAirlineCode: z.string().min(1),
    provider: z.string().min(1),
    privateFare: z.boolean(),
    seatClass: optional(z.enum(SeatClass)),
    isMergeFlight: z.boolean(),
    isNdc: z.boolean(),
});

/** Schema của field `data`: danh sách flight offer */
export const FlightSearchResponseSchema = z.array(FlightOfferSchema);