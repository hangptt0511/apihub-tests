// schemas/rebook.schema.ts
import { z } from 'zod';
import { FlightInfoSchema, SuccessBookingSchema } from './booking-create.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

/** Response PRICING_REBOOK: flightInfo bắt buộc theo tài liệu. Phần chung BasePricingResponse chưa có tài liệu nên chỉ kiểm pricingKey */
export const PricingRebookResponseSchema = z.object({
    flightInfo: FlightInfoSchema,
    pricingKey: optional(z.string()),
}).passthrough();

/** Response REBOOK: cùng cấu trúc với Create booking (FlightBookingResponse) */
export const RebookResponseSchema = SuccessBookingSchema;
