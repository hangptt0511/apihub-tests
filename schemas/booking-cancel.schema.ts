// schemas/booking-cancel.schema.ts
import { z } from 'zod';
import { FlightInfoSchema, FlightTicketSchema, TravelerInfoSchema } from './booking-create.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

export const BookingCancellationResponseSchema = z.object({
    pnrNumber: optional(z.string()),
    status: optional(z.string()),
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
    tickets: optional(z.array(FlightTicketSchema)),
    systemStatus: optional(z.string()),
}).passthrough();
