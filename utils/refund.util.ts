// utils/refund.util.ts
import type { BookingRetrieveRequest, BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { FLIGHT_TICKET_SERVICE_TYPE, FULL_REFUND_PROVIDERS } from '../models/enums';
import type { FlightTicket } from '../models/flight-order.model';
import type { PricingRefundRequest } from '../models/refund.model';
import type { BookingScenario, TravelerData } from '../data/booking.data';
import { same } from './flight.utils';

const flightTicketsOf = (booking: BookingRetrieveResponse): FlightTicket[] =>
    (booking.tickets ?? []).filter((t) => t.serviceType === FLIGHT_TICKET_SERVICE_TYPE);

/** Bỏ vé thiếu số và số trùng */
const numbersOf = (tickets: FlightTicket[]): string[] => [
    ...new Set(tickets.map((t) => t.ticketNumber?.trim()).filter((n): n is string => !!n)),
];

/** Số vé chuyến bay (serviceType = FLIGHT) của booking; không lấy vé ghế / dịch vụ */
export const flightTicketNumbersOf = (booking: BookingRetrieveResponse): string[] => numbersOf(flightTicketsOf(booking));

/** Vé dịch vụ (ghế, hành lý, suất ăn): có serviceType và khác FLIGHT */
const serviceTicketsOf = (booking: BookingRetrieveResponse): FlightTicket[] =>
    (booking.tickets ?? []).filter((t) => !!t.serviceType && t.serviceType !== FLIGHT_TICKET_SERVICE_TYPE);

/** Scenario có mua ghế hoặc dịch vụ: booking phải có vé dịch vụ */
export const hasAddOns = ({ seatOfferRequests, ancillaryOfferRequests }: Pick<BookingScenario, 'seatOfferRequests' | 'ancillaryOfferRequests'>): boolean =>
    !!seatOfferRequests?.length || !!ancillaryOfferRequests?.length;

/** Số vé dịch vụ của booking */
export const serviceTicketNumbersOf = (booking: BookingRetrieveResponse): string[] => numbersOf(serviceTicketsOf(booking));

/** Số mọi vé của booking: vé FLIGHT trước, rồi vé dịch vụ */
export const allTicketNumbersOf = (booking: BookingRetrieveResponse): string[] =>
    [...new Set([...flightTicketNumbersOf(booking), ...serviceTicketNumbersOf(booking)])];

/** Hai vé của cùng hành khách: so travelerId khi cả hai có, không thì so họ tên (và travelerType khi cả hai có) */
const isSameTicketTraveler = (a: FlightTicket, b: FlightTicket): boolean => {
    if (a.travelerId && b.travelerId) return same(a.travelerId, b.travelerId);
    if (a.travelerType && b.travelerType && !same(a.travelerType, b.travelerType)) return false;
    const keyOf = (t: FlightTicket) => nameKey(t.lastName, t.firstName) || nameKey(t.fullName);
    return !!keyOf(a) && keyOf(a) === keyOf(b);
};

/**
 * Vé FLIGHT đã chọn kèm vé dịch vụ của cùng hành khách (vé dịch vụ là vé riêng, phải gửi số vé cùng vé bay).
 * Vé dịch vụ không ghép được với hành khách nào của vé đã chọn thì không lấy
 */
export const withServiceTicketsOf = (booking: BookingRetrieveResponse, flightTicketNumbers: string[]): string[] => {
    const selected = flightTicketsOf(booking).filter((t) => flightTicketNumbers.some((n) => same(n, t.ticketNumber)));
    const services = serviceTicketsOf(booking).filter((s) => selected.some((t) => isSameTicketTraveler(t, s)));
    return [...new Set([...flightTicketNumbers, ...numbersOf(services)])];
};

/** Danh xưng hãng có thể ghép vào cuối tên trên vé ("VAN AN MR", "VAN ANMR"); rỗng = không ghép */
const TITLE_SUFFIXES: readonly string[] = ['', 'MR', 'MRS', 'MS', 'MISS', 'MSTR'];

/** "Nguyen", "Van An" → "NGUYENVANAN": viết hoa, chỉ giữ chữ cái. Dùng chung với divide.util */
export const nameKey = (...parts: (string | undefined)[]): string => parts.join('').toUpperCase().replace(/[^A-Z]/g, '');

/** Tên trên vé là của hành khách này: so cả họ + tên và tên + họ, từ firstName / lastName hoặc fullName */
const hasNameOf = (ticket: FlightTicket, { name }: TravelerData): boolean => {
    const ticketKeys = [nameKey(ticket.lastName, ticket.firstName), nameKey(ticket.fullName)];
    return [nameKey(name.lastName, name.firstName), nameKey(name.firstName, name.lastName)].some((key) =>
        ticketKeys.some((t) => t.startsWith(key) && TITLE_SUFFIXES.includes(t.slice(key.length))),
    );
};

/**
 * Số vé FLIGHT của một hành khách. Loại khách chỉ có một người trong booking thì lấy theo travelerType của vé;
 * nhiều người cùng loại, hoặc vé không có travelerType, thì so thêm tên. Không tìm thấy thì trả rỗng
 */
export const flightTicketNumbersOfTraveler = (
    booking: BookingRetrieveResponse,
    travelers: TravelerData[],
    traveler: TravelerData,
): string[] => {
    const isOnlyOfType = travelers.filter((t) => t.travelerType === traveler.travelerType).length === 1;
    return numbersOf(
        flightTicketsOf(booking).filter((ticket) => {
            if (!ticket.travelerType) return hasNameOf(ticket, traveler);
            return same(ticket.travelerType, traveler.travelerType) && (isOnlyOfType || hasNameOf(ticket, traveler));
        }),
    );
};

/** Provider chỉ cho hoàn tất cả vé của booking (FULL_REFUND_PROVIDERS) */
export const requiresFullRefund = (provider?: string): boolean => FULL_REFUND_PROVIDERS.includes(provider ?? '');

/**
 * Hoàn tất cả (refundAll): refundAllTicket = true, không gửi listTicket.
 * Còn lại luôn chỉ định vé qua listTicket (refundAllTicket = false), kể cả khi chọn hết vé của booking
 */
export const buildPricingRefundRequest = (
    { pnrNumber, airline }: BookingRetrieveRequest,
    listTicket: string[],
    refundAll: boolean,
): PricingRefundRequest =>
    refundAll
        ? { pnrNumber, airline, refundAllTicket: true }
        : { pnrNumber, airline, refundAllTicket: false, listTicket };
