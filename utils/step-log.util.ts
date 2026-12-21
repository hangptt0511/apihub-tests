// utils/step-log.util.ts
/**
 * Dựng dòng `in` / `out` dưới hàng lần gọi trong khối log fail (specs/test-logging.md mục 5.8):
 * dữ liệu chính gửi lên và giá trị chọn cho bước sau. Hàm thuần, không assert.
 * Chỉ đọc các trường chọn sẵn; không đưa tên khách, email, sessionKey, pricingKey vào đây.
 */
import type { ExpectedResponse } from '../core/types';
import type { AncillaryOfferResponse } from '../models/ancillary-offer.model';
import type { FlightSearchRequest } from '../models/flight-search.model';
import type { PricingExchangeIssueBookingResponse } from '../models/exchange-issue-booking.model';
import type { RefundTicket } from '../models/refund.model';
import type { SeatSelection } from '../models/seat-offer.model';
import type { VoidTicketRequest, VoidTicketResponse } from '../models/void-ticket.model';
import type { DivideBookingResponse } from '../models/divide-booking.model';
import type { BookingScenario, Leg, TemplateVars } from '../data/booking.data';
import { purchasedAncillaries } from './booking-flow.utils';
import type { SelectedVoidTicket } from './void.util';
import type { DivideTraveler } from './divide.util';
import { formatExpected } from './test-log.util';
import { amountOf, exchangeFeeOf, type ExchangeTarget } from './exchange.util';
import { flightKeysOf, offerKeyOf, round2, same, toArray, type TripCandidate } from './flight.utils';

const orDash = (value: unknown): string => (value === undefined || value === null || value === '' ? '-' : String(value));
const money = (value: number): string => (Number.isFinite(value) ? String(round2(value)) : '-');

/** "2026-12-16" → "16/12/2026" */
const dateText = (date: string): string => date.slice(0, 10).split('-').reverse().join('/');

/** Khoá chuyến "VJ624@2026-12-16T08:00" → "VJ624 16/12 08:00"; chuyến nối nối bằng " + " */
const flightText = (flightKey: string, { time = true }: { time?: boolean } = {}): string =>
    flightKey
        .split('+')
        .filter(Boolean)
        .map((segment) => {
            const [flight, at = ''] = segment.split('@');
            return [flight, dateText(at).slice(0, 5), time ? at.slice(11, 16) : ''].filter(Boolean).join(' ');
        })
        .join(' + ') || '-';

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

/** "VJ  SGN-DAD 16/12/2026, DAD-SGN 20/12/2026  1 ADULT" */
export function searchInput(request: FlightSearchRequest, scenario: BookingScenario): string[] {
    const routes = request.originDestinations.map(
        (d) => `${d.originLocationCode}-${d.destinationLocationCode} ${dateText(d.departureDate)}`,
    );
    const travelers = [
        { count: scenario.adult, type: 'ADULT' },
        { count: scenario.child, type: 'CHILD' },
        { count: scenario.infant, type: 'INFANT' },
    ]
        .filter(({ count }) => Number(count) > 0)
        .map(({ count, type }) => `${count} ${type}`);
    return [[request.airlines.join(','), routes.join(', '), travelers.join(', ')].join('  ')];
}

const fareClassOf = ({ fareOption, itineraryId }: TripCandidate): string => {
    const details = (fareOption?.fares ?? []).flatMap((f) => f.fareDetailsBySegment ?? []);
    return [...new Set(details.filter((d) => same(d.itineraryId, itineraryId)).map((d) => orDash(d.fareClassCode)))].join('/') || '-';
};

/** Chuyến + hạng + giá vé của một offer đã chọn: "VJ624 16/12 08:00 class E 4236783" */
export const offerText = (trip: TripCandidate): string =>
    `${flightText(trip.flightKey)} class ${fareClassOf(trip)} ${money(trip.price.fareTotal)}`;

/**
 * Chuyến đã chọn của từng chặng: "D: VJ624 16/12 08:00 class E 4236783".
 * Offer gộp nhiều chặng chỉ có một giá chung: in riêng dòng "D+R: total 8513783".
 */
export function selectedOffersOutput(trips: { leg: string; trip: TripCandidate }[]): string[] {
    const groups = new Map<string, { leg: string; trip: TripCandidate }[]>();
    for (const t of trips) groups.set(offerKeyOf(t.trip), [...(groups.get(offerKeyOf(t.trip)) ?? []), t]);
    return [...groups.values()].flatMap((group) =>
        group.length === 1
            ? [`${group[0].leg}: ${offerText(group[0].trip)}`]
            : [
                  ...group.map(({ leg, trip }) => `${leg}: ${flightText(trip.flightKey)} class ${fareClassOf(trip)}`),
                  `${group.map(({ leg }) => leg).join('+')}: total ${money(group[0].trip.price.fareTotal)}`,
              ],
    );
}

/* ------------------------------------------------------------------ */
/* Seat / Ancillary                                                    */
/* ------------------------------------------------------------------ */

const addOnText = (leg: string, name: string, a: { travelerId?: string; itineraryId?: string; segmentId?: string }): string =>
    `${leg}: ${name}  traveler ${orDash(a.travelerId)}  itinerary ${orDash(a.itineraryId)}  segment ${orDash(a.segmentId)}`;

/** Ghế đã chọn của chặng, mỗi ghế một dòng: "D: 12A  traveler 1  itinerary 1  segment 1" */
export const seatsOutput = (scenario: BookingScenario, leg: Leg, seats: SeatSelection[]): string[] =>
    seats.map((s) => {
        const request = scenario.seatOfferRequests?.find((r) => r.rowNumber === `{{rowNumber${leg}${s.seatIndex}}}`);
        return addOnText(leg, `${s.rowNumber}${s.columnId}`, { ...s, travelerId: request?.travelerId });
    });

/**
 * Dịch vụ scenario mua ở lần gọi thứ `call` của chặng, mỗi dịch vụ một dòng:
 * "D: BAGGAGE 20 KG  traveler 1  itinerary 1  segment 1". itinerary / segment là giá trị gửi ở Confirm price.
 */
export function ancillariesOutput(
    scenario: BookingScenario,
    leg: Leg,
    call: number,
    vars: TemplateVars,
    data: AncillaryOfferResponse,
): string[] {
    return purchasedAncillaries(scenario, leg, call, vars, data).map(({ request, offer }) => {
        const weight = offer?.weight ? `${offer.weight} ${offer.unitOfMeasure ?? ''}`.trim() : '';
        const quantity = (request.quantity ?? 1) > 1 ? ` x${request.quantity}` : '';
        return addOnText(leg, `${request.category} ${weight || orDash(offer?.name)}${quantity}`, request);
    });
}

/* ------------------------------------------------------------------ */
/* Confirm price / Booking                                             */
/* ------------------------------------------------------------------ */

type PricedInfo = { totalPrice?: number };

const totalOf = (infos: PricedInfo | PricedInfo[] | null | undefined): string => {
    const list = toArray(infos);
    return money(list.length > 0 ? list.reduce((s, i) => s + amountOf(i.totalPrice), 0) : NaN);
};

/** "total 8513783": tổng mọi quotation */
export const confirmOutput = (quotes: { flightInfo?: PricedInfo }[] | null | undefined): string[] =>
    [`total ${totalOf(toArray(quotes).flatMap((q) => toArray(q.flightInfo)))}`];

interface BookingLike {
    pnrNumber?: string;
    status?: string;
    flightInfo?: PricedInfo[] | null;
    tickets?: unknown[] | null;
}

/** "TICKETED total 8513783  tickets 1" */
export const bookingText = (booking: BookingLike | null | undefined): string =>
    `${orDash(booking?.status)}${booking?.flightInfo ? ` total ${totalOf(booking.flightInfo)}` : ''}  tickets ${booking?.tickets?.length ?? 0}`;

/** Booking vừa tạo, mỗi PNR một dòng: "EPRHBG TICKETED total 8513783" */
export const createdOutput = (bookings: BookingLike[] | null | undefined): string[] =>
    (bookings ?? []).map((b) => `${orDash(b.pnrNumber)} ${orDash(b.status)} total ${totalOf(b.flightInfo)}`);

/* ------------------------------------------------------------------ */
/* Exchange                                                            */
/* ------------------------------------------------------------------ */

/** "DAD-SGN 20/12/2026 -> 21/12/2026  scope itinerary" */
export const searchByPnrInput = (target: ExchangeTarget, newDate: string): string[] => [
    `${target.originLocationCode}-${target.destinationLocationCode} ${dateText(target.departureDate)} -> ${dateText(newDate)}  scope ${target.scope}`,
];

/** "VJ625 20/12 -> VJ627 21/12" */
export const exchangeInput = (target: ExchangeTarget, offer: TripCandidate): string[] => [
    `${flightText(target.flightKey, { time: false })} -> ${flightText(offer.flightKey, { time: false })}`,
];

/** "oldPrice 4277000  fee 378000": tổng của mọi hành khách */
export const exchangePricingOutput = (data: PricingExchangeIssueBookingResponse | null): string[] => {
    const fares = data?.fares ?? [];
    if (!data || fares.length === 0) return [];
    const oldPrice = fares.reduce((s, f) => s + amountOf(f.changePrice?.oldPrice), 0);
    return [`oldPrice ${money(oldPrice)}  fee ${money(exchangeFeeOf(data))}`];
};

/** Một dòng cho booking trước và một dòng cho booking sau khi đổi: "new: VJ624 ..., VJ627 ...  TICKETED total ..." */
export const exchangedOutput = (
    data: { oldBooking?: BookingLike & { flightInfo?: unknown }; newBooking?: BookingLike & { flightInfo?: unknown } } | null,
): string[] =>
    ([['old', data?.oldBooking], ['new', data?.newBooking]] as const).flatMap(([label, booking]) =>
        booking
            ? [`${label}: ${flightKeysOf(booking.flightInfo as Parameters<typeof flightKeysOf>[0]).map((k) => flightText(k, { time: false })).join(', ') || '-'}  ${bookingText(booking)}`]
            : [],
    );

/* ------------------------------------------------------------------ */
/* Refund                                                              */
/* ------------------------------------------------------------------ */

/** Vé đã chọn để hoàn: "tickets 1/2: 7382400000001"; hoàn tất cả: "all tickets 2/2: ..." */
export const refundInput = (listTicket: string[], total: number, refundAll: boolean): string[] => [
    `${refundAll ? 'all ' : ''}tickets ${listTicket.length}/${total}: ${listTicket.join(', ')}`,
];

/** Mỗi vé một dòng: "7382400000001  amount 1500000  tax 300000  fee 450000" */
export const refundOutput = (tickets: RefundTicket[] | null | undefined): string[] =>
    (tickets ?? []).map((t) =>
        [
            orDash(t.ticketNumber),
            `amount ${money(amountOf(t.refundableAmount?.amount))}`,
            `tax ${money(amountOf(t.refundableTax?.amount))}`,
            `fee ${money(amountOf(t.fee))}`,
        ].join('  '),
    );

/* ------------------------------------------------------------------ */
/* Void                                                                */
/* ------------------------------------------------------------------ */

/** "7382400000001 (OPEN), 7382400000003 (OPEN)" */
const voidTicketsText = (tickets: SelectedVoidTicket[]): string =>
    tickets.map(({ ticketNumber, ticketType }) => `${ticketNumber} (${orDash(ticketType)})`).join(', ');

/** "tickets 2/4: 7382400000001 (OPEN), 7382400000003 (OPEN)  cancelPnr false"; void tất cả thì có "all" ở đầu */
export const voidInput = ({ voidAllTicket, cancelPnr }: VoidTicketRequest, tickets: SelectedVoidTicket[], total: number): string[] => [
    `${voidAllTicket ? 'all ' : ''}tickets ${tickets.length}/${total}: ${voidTicketsText(tickets)}  cancelPnr ${cancelPnr}`,
];

/** Ghi chú ở dòng pass: "void: 738... (OPEN)"; negative case: "expected 406 FLIGHT_VOID_INDIVIDUAL_NOT_SUPPORTED" */
export const voidPassNote = (tickets: SelectedVoidTicket[], expected?: ExpectedResponse): string =>
    expected ? `expected ${formatExpected(expected)}` : `void: ${voidTicketsText(tickets)}`;

/** "systemStatus HOLD  voided 2: 7382400000001, 7382400000003" */
export const voidOutput = (data: VoidTicketResponse | null | undefined): string[] => {
    const tickets = data?.voidedTickets ?? [];
    return [`systemStatus ${orDash(data?.systemStatus)}  voided ${tickets.length}: ${tickets.join(', ') || '-'}`];
};

/* ------------------------------------------------------------------ */
/* Divide                                                              */
/* ------------------------------------------------------------------ */

/** "1 ADULT (7382400000001)" theo id trong Retrieve; không in tên khách */
const divideTravelersText = (travelers: DivideTraveler[]): string =>
    travelers.map(({ traveler, booking, tickets }) => `${orDash(booking?.id)} ${traveler.travelerType} (${tickets.join(', ') || '-'})`).join(', ');

/** "travelers 2/4: 1 ADULT (7382400000001), 3 CHILD (7382400000003)" */
export const divideInput = (travelers: DivideTraveler[], total: number): string[] => [
    `travelers ${travelers.length}/${total}: ${divideTravelersText(travelers)}`,
];

/** Ghi chú ở dòng pass: "divide: 1 ADULT (738...) -> NEWPNR"; negative: "expected Failed 4xx" */
export const dividePassNote = (travelers: DivideTraveler[], newPnrNumber?: string, expectFailure = false): string =>
    expectFailure ? 'expected Failed 4xx' : `divide: ${divideTravelersText(travelers)} -> ${orDash(newPnrNumber)}`;

/** "new PNR ABC123  old PNR XYZ789" */
export const divideOutput = (data: DivideBookingResponse | null | undefined): string[] => [
    `new PNR ${orDash(data?.newPnrNumber)}  old PNR ${orDash(data?.oldPnrNumber)}`,
];

/* ------------------------------------------------------------------ */
/* Rebook                                                              */
/* ------------------------------------------------------------------ */

/** "isOldPnr false  booking TICKETED total 8513783  tickets 4" */
export const rebookInput = (isOldPnr: string, booking: BookingLike | null | undefined): string[] => [
    `isOldPnr ${isOldPnr}  booking ${bookingText(booking)}`,
];

/** "total 8513783  VN213 16/12 08:00, VN218 20/12 19:00" */
export const rebookPricingOutput = (flightInfo: (PricedInfo & { itineraries?: unknown[] }) | null | undefined): string[] => [
    `total ${flightInfo ? totalOf(flightInfo) : '-'}  ${flightKeysOf(flightInfo).map((key) => flightText(key)).join(', ') || '-'}`,
];

/** Ghi chú ở dòng pass: "rebook: ABC123 -> XYZ789" */
export const rebookPassNote = (oldPnrNumber: string, newPnrNumber?: string): string =>
    `rebook: ${oldPnrNumber} -> ${orDash(newPnrNumber)}`;
