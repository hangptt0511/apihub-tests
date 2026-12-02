// schemas/booking-create.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

// taxes có thể là number (model) hoặc mảng {amount} (response search), cho phép cả hai
const PriceSchema = z.object({
    currency: optional(z.string()),
    total: optional(z.number()),
    base: optional(z.number()),
    taxes: optional(z.union([z.number(), z.array(z.object({ amount: z.number() }).passthrough())])),
}).passthrough();

const FareSchema = z.object({
    travelerId: optional(z.string()),
    travelerType: optional(z.string()),    // dùng string, không dùng nativeEnum
    price: optional(PriceSchema),
    fareDetailsBySegment: optional(z.union([z.object({}).passthrough(), z.array(z.object({}).passthrough())])),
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
    ticketNumber: optional(z.string()),
}).passthrough();

const AncillarySchema = z.object({
    price: optional(PriceSchema),
    name: optional(z.string()),
    category: optional(z.string()),
    itineraryId: optional(z.string()),
    segmentId: optional(z.string()),
    travelerId: optional(z.string()),
    ticketNumber: optional(z.string()),
    quantity: optional(z.union([z.string(), z.number()])),
    unitOfMeasure: optional(z.string()),
    weight: optional(z.union([z.string(), z.number()])),
    piece: optional(z.union([z.string(), z.number()])),
    freeText: optional(z.string()),
}).passthrough();

const FlightInfoSchema = z.object({
    triptype: optional(z.string()),
    itineraries: optional(z.array(z.object({}).passthrough())),
    currency: optional(z.string()),
    totalPrice: optional(z.number()),
    validatingAirlineCodes: optional(z.array(z.string())),
    selectedValidatingAirlineCode: optional(z.string()),
    provider: optional(z.string()),
    privateFare: optional(z.boolean()),
    fares: optional(z.array(FareSchema)),
    seatClass: optional(z.string()),
    seats: optional(z.array(SeatSchema)),
    ancillaries: optional(z.array(AncillarySchema)),
    isNdc: optional(z.boolean()),
    availableCredit: optional(z.union([z.number(), z.string()])),
}).passthrough();

const TravelerInfoSchema = z.object({
    id: z.string(),
    associatedAdultId: optional(z.string()),
    ticketNo: optional(z.string()),
}).passthrough();

const BookingSchema = z.object({
    pnrNumber: optional(z.string()),
    airlinePnrNumbers: optional(z.string()),
    status: optional(z.string()),
    bookingDate: optional(z.string()),
    airlineLastTicketingDate: optional(z.string()),
    bookerLastTicketingDate: optional(z.string()),
    // Model ghi mảng nhưng script Postman đọc như object, cho phép cả hai
    flightInfo: optional(z.union([FlightInfoSchema, z.array(FlightInfoSchema)])),
    travelers: optional(z.array(TravelerInfoSchema)),
    bookingContacts: optional(z.array(z.object({}).passthrough())),
    ticketingDate: optional(z.string()),
    fareLastTicketingDate: optional(z.string()),
    provider: optional(z.string()),
    tickets: optional(z.array(z.object({}).passthrough())),
    remarkInfos: optional(z.array(z.object({}).passthrough())),
    ticketFace: optional(z.string()),
    systemStatus: optional(z.string()),
    airline: optional(z.string()),
}).passthrough();

export const SuccessBookingSchema = z.object({
    bookings: optional(z.array(BookingSchema)),
    orderNumber: optional(z.string()),
}).passthrough();