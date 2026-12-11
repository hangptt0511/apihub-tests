// schemas/ticket-issue.schema.ts
import { z } from 'zod';
import { FlightTicketSchema } from './booking-create.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

const TravelerSchema = z.object({
    id: optional(z.string()),
    travelerType: optional(z.string()),
}).passthrough();

export const TicketIssueResponseSchema = z.object({
    pnrNumber: optional(z.string()),
    status: optional(z.string()),          // BookingStatus: dùng string, không dùng enum
    travelers: optional(z.array(TravelerSchema)),
    tickets: optional(z.array(FlightTicketSchema)),
    newConfirmPrice: optional(z.number()),
    systemStatus: optional(z.string()),
}).passthrough();
