// schemas/booking-retrieve.schema.ts
import { z } from 'zod';
import { FlightInfoSchema, FlightTicketSchema, TravelerInfoSchema } from './booking-create.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

/** Endorsement / Osi / Sk dùng chung cấu trúc theo tài liệu */
const IndexedContentSchema = z.object({
    index: optional(z.string()),
    endorsementContent: optional(z.string()),
}).passthrough();

export const BookingRetrieveResponseSchema = z.object({
    bookingDate: optional(z.string()),
    airlineLastTicketingDate: optional(z.string()),
    fareLastTicketingDate: optional(z.string()),
    bookerLastTicketingDate: optional(z.string()),
    // Giống Create booking: model ghi mảng nhưng có lúc trả object, cho phép cả hai
    flightInfo: optional(z.union([FlightInfoSchema, z.array(FlightInfoSchema)])),
    travelers: optional(z.array(TravelerInfoSchema)),
    bookingContacts: optional(z.array(z.object({}).passthrough())),
    ticketingDate: optional(z.string()),
    provider: optional(z.string()),
    pnrNumber: optional(z.string()),
    orderNumber: optional(z.string()),
    // Tài liệu ghi List string, Create booking trả string: cho phép cả hai
    airlinePnrNumbers: optional(z.union([z.string(), z.array(z.string())])),
    status: optional(z.string()),
    airline: optional(z.string()),
    tickets: optional(z.array(FlightTicketSchema)),
    remarkInfos: optional(z.array(z.object({}).passthrough())),
    osiList: optional(z.array(IndexedContentSchema)),
    endorsements: optional(z.array(IndexedContentSchema)),
    ticketFace: optional(z.string()),
    systemStatus: optional(z.string()),
    skList: optional(z.array(IndexedContentSchema)),
}).passthrough();
