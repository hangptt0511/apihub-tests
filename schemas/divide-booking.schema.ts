// schemas/divide-booking.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

/** Response DIVIDE. newPnrNumber bắt buộc theo tài liệu; có rỗng không thì assertUsable của validator kiểm */
export const DivideBookingResponseSchema = z.object({
    newPnrNumber: z.string(),
    newTicketFace: optional(z.string()),
    oldPnrNumber: optional(z.string()),
    oldTicketFace: optional(z.string()),
}).passthrough();
