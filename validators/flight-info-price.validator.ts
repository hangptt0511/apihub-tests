// validators/flight-info-price.validator.ts
/**
 * Giá trong một booking phải tự khớp:
 * - Từng fare: price.total = base + taxes + serviceFee - commission - discount
 * - Booking đã đổi vé: phí đổi của từng hành khách nằm trong taxes (code PENALTY), nên đã có trong fares.total
 * - Tổng flightInfo.totalPrice = Σ fares.total + seats + ancillaries (không áp dụng cho body webhook kế toán:
 *   totalPrice ở đó là tiền đổi vé, nên webhook chỉ dùng expectFarePricesConsistent)
 * Mọi kiểm tra là expect.soft: một lần chạy thấy hết chỗ lệch.
 */
import { expect } from '@playwright/test';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { PENALTY_TAX_CODE, TICKET_SERVICE_TYPE } from '../models/enums';
import type { PricingExchangeIssueBookingResponse } from '../models/exchange-issue-booking.model';
import type { BookingFlightInfo, FlightTicket } from '../models/flight-order.model';
import { amountOf } from '../utils/exchange.util';
import {
    fareTotalMismatchMessage,
    fareTotalOf,
    penaltyOf,
    priceMismatchMessage,
    round2,
    same,
    sumPrices,
    toArray,
    totalPriceMismatchMessage,
} from '../utils/flight.utils';

/** Từng fare: price.total = tổng các thành phần. `detailed`: in thành phần (chỉ Retrieve, specs/price-match.md mục 3.2a) */
export function expectFarePricesConsistent(tag: string, infos: BookingFlightInfo[], detailed: boolean): void {
    infos.flatMap((f) => f.fares ?? []).forEach((f) => {
        expect
            .soft(
                round2(f.price?.total ?? 0),
                fareTotalMismatchMessage(`${tag} fares.travelerId (${f.travelerId})`, f.price, detailed),
            )
            .toBeCloseTo(fareTotalOf(f.price), 2);
    });
}

/** Từng fare = tổng thành phần; totalPrice = fares + seats + ancillaries. Cùng rule cho mọi lần Retrieve, oldBooking và newBooking */
export function expectFlightInfoPricesConsistent(tag: string, infos: BookingFlightInfo[], detailed: boolean): void {
    expectFarePricesConsistent(tag, infos, detailed);

    const totalPrice = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));
    const parts = {
        fares: sumPrices(infos.flatMap((f) => f.fares ?? [])),
        seats: sumPrices(infos.flatMap((f) => f.seats ?? [])),
        ancillaries: sumPrices(infos.flatMap((f) => f.ancillaries ?? [])),
    };
    expect
        .soft(totalPrice, totalPriceMismatchMessage(tag, totalPrice, parts, detailed))
        .toBeCloseTo(round2(parts.fares + parts.seats + parts.ancillaries), 2);
}

/**
 * Giá vé của booking chưa đổi vé (theo script Postman). Không có vé thì bỏ qua.
 * Không dùng cho booking đã đổi: tickets có cả vé cũ, VN chỉ ghi phần thu thêm ở vé mới, 9G ghi đủ giá ở cả hai vé.
 * - vé chuyến bay (serviceType khác SEAT/ANCILLARY) bằng giá fare của đúng hành khách;
 *   tổng mọi vé = totalPrice; tổng vé SEAT = tổng seats; tổng vé ANCILLARY = tổng ancillaries
 */
export function expectTicketPricesConsistent(tag: string, data: BookingRetrieveResponse): void {
    const tickets = data.tickets ?? [];
    if (tickets.length === 0) return;

    const infos = toArray(data.flightInfo);
    const fares = infos.flatMap((f) => f.fares ?? []);
    const seatsTotal = sumPrices(infos.flatMap((f) => f.seats ?? []));
    const ancillariesTotal = sumPrices(infos.flatMap((f) => f.ancillaries ?? []));
    const totalPrice = round2(infos.reduce((s, f) => s + (f.totalPrice ?? 0), 0));

    const priceOf = (t: FlightTicket) => round2(t.price?.total ?? 0);
    const sumOf = (items: FlightTicket[]) => round2(items.reduce((s, t) => s + priceOf(t), 0));
    const seatTickets = tickets.filter((t) => t.serviceType === TICKET_SERVICE_TYPE.SEAT);
    const ancillaryTickets = tickets.filter((t) => t.serviceType === TICKET_SERVICE_TYPE.ANCILLARY);
    const flightTickets = tickets.filter((t) => !seatTickets.includes(t) && !ancillaryTickets.includes(t));

    // Vé chuyến bay: giá bằng fare của đúng hành khách
    flightTickets.forEach((t) => {
        const tt = `${tag} ticket ${t.ticketNumber}`;
        const fare = fares.find((f) => same(f.travelerId, t.travelerId));
        expect.soft(fare, `${tt}: no fare for traveler ${t.travelerId}`).toBeDefined();
        if (fare) {
            expect
                .soft(priceOf(t), `${tt}: ticket price differs from fare price of traveler ${t.travelerId}`)
                .toBeCloseTo(round2(fare.price?.total ?? 0), 2);
        }
    });

    const sumTickets = sumOf(tickets);
    expect
        .soft(totalPrice, priceMismatchMessage(`${tag} flightInfo.totalPrice`, totalPrice, 'sum of tickets', sumTickets))
        .toBeCloseTo(sumTickets, 2);
    expect
        .soft(sumOf(seatTickets), priceMismatchMessage(`${tag} sum of SEAT tickets`, sumOf(seatTickets), 'flightInfo.seats', seatsTotal))
        .toBeCloseTo(seatsTotal, 2);
    expect
        .soft(sumOf(ancillaryTickets), priceMismatchMessage(`${tag} sum of ANCILLARY tickets`, sumOf(ancillaryTickets), 'flightInfo.ancillaries', ancillariesTotal))
        .toBeCloseTo(ancillariesTotal, 2);
}

/** Phí đổi của từng hành khách phải trả về trong taxes (code PENALTY), bằng changePrice.fee ở bước tính giá */
export function expectPenaltiesMatch(tag: string, infos: BookingFlightInfo[], pricing: PricingExchangeIssueBookingResponse): void {
    const fares = infos.flatMap((f) => f.fares ?? []);
    for (const { travelerId, changePrice } of pricing.fares ?? []) {
        const fee = amountOf(changePrice?.fee);
        // Thiếu phí ở bước tính giá: ExchangePricingValidator đã báo
        if (Number.isNaN(fee)) continue;
        const penalty = round2(fares.filter((f) => same(f.travelerId, travelerId)).reduce((sum, f) => sum + penaltyOf(f.price), 0));
        expect
            .soft(
                penalty,
                priceMismatchMessage(`${tag} fares.travelerId (${travelerId}) taxes ${PENALTY_TAX_CODE}`, penalty, 'pricing fee', fee),
            )
            .toBeCloseTo(fee, 2);
    }
}
