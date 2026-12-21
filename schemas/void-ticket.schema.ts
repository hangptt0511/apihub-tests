// schemas/void-ticket.schema.ts
import { z } from 'zod';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

/** Response VOID. systemStatus dùng string, không dùng enum: tài liệu chưa liệt kê giá trị */
export const VoidTicketResponseSchema = z.object({
    pnrNumber: optional(z.string()),
    voidedTickets: optional(z.array(z.string())),
    systemStatus: optional(z.string()),
}).passthrough();
