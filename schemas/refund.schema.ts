// schemas/refund.schema.ts
import { z } from 'zod';
import { TravelerInfoSchema } from './booking-create.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

const PricingAmountSchema = z.object({
    amount: z.number(),
    currency: optional(z.string()),
}).passthrough();

const RefundTicketSchema = z.object({
    ticketNumber: z.string(),
    refundableAmount: PricingAmountSchema,
    refundableTax: PricingAmountSchema,
    fee: optional(z.number()),
    currency: optional(z.string()),
    travelerInfo: optional(TravelerInfoSchema),
}).passthrough();

/** Response PRICING_REFUND. Phần chung BasePricingResponse chưa có tài liệu nên không kiểm */
export const PricingRefundResponseSchema = z.object({
    pnrNumber: optional(z.string()),
    refundTickets: optional(z.array(RefundTicketSchema)),
    pricingKey: optional(z.string()),
}).passthrough();

/** Response REFUND (hoàn vé thật) */
export const SaveRefundResponseSchema = z.object({
    pnrNumber: optional(z.string()),
    refundTickets: optional(z.array(RefundTicketSchema)),
}).passthrough();
