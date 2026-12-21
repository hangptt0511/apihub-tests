// schemas/exchange-issue-booking.schema.ts
import { z } from 'zod';
import { BookingRetrieveResponseSchema } from './booking-retrieve.schema';

const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullish();

const ExchangePriceSchema = z.object({
    currency: optional(z.string()),
    // Tài liệu ghi string, oldPrice / newPrice là số: cho phép cả hai
    fee: optional(z.union([z.string(), z.number()])),
    oldPrice: optional(z.number()),
    newPrice: optional(z.number()),
    amountDue: optional(z.union([z.string(), z.number()])),
}).passthrough();

const RebookFareSchema = z.object({
    travelerId: optional(z.string()),
    travelerType: optional(z.string()),    // dùng string, không dùng nativeEnum
    changePrice: optional(ExchangePriceSchema),
}).passthrough();

/** Response PRICING_EXCHANGE. Phần chung BasePricingResponse chưa có tài liệu nên chỉ kiểm currency, pricingKey, fee và fares */
export const PricingExchangeIssueBookingResponseSchema = z.object({
    currency: optional(z.string()),
    pricingKey: optional(z.string()),
    fee: optional(z.union([z.string(), z.number()])),
    fares: optional(z.array(RebookFareSchema)),
}).passthrough();

/** Response EXCHANGE: booking trước và sau khi đổi, cùng cấu trúc với Retrieve */
export const ExchangeIssueBookingResponseSchema = z.object({
    oldBooking: optional(BookingRetrieveResponseSchema),
    newBooking: optional(BookingRetrieveResponseSchema),
}).passthrough();
