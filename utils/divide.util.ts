// utils/divide.util.ts
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import type { TravelerInfo } from '../models/flight-order.model';
import type { TravelerData } from '../data/booking.data';
import { flightTicketNumbersOfTraveler, nameKey } from './refund.util';
import { same } from './flight.utils';

/** Hành khách của scenario và hành khách tương ứng trong Retrieve; booking = null khi Retrieve không có khách này */
export interface DivideTraveler {
    traveler: TravelerData;
    booking: TravelerInfo | null;
    /** Số vé FLIGHT của hành khách ở Retrieve trước khi tách */
    tickets: string[];
}

/** Khoá tên "NGUYENVANAN" (họ + tên) để ghép hành khách giữa scenario và Retrieve */
export const travelerNameKey = (name: { firstName?: string; lastName?: string } | undefined): string =>
    nameKey(name?.lastName, name?.firstName);

/**
 * Hành khách trong Retrieve ứng với một hành khách của scenario: cùng travelerType và cùng họ + tên.
 * Không so id: id trong Retrieve do backend đánh, có thể khác id gửi lúc Create booking
 */
export const bookingTravelerOf = (booking: BookingRetrieveResponse, traveler: TravelerData): TravelerInfo | null =>
    (booking.travelers ?? []).find(
        (t) => same(t.travelerType, traveler.travelerType) && travelerNameKey(t.name) === travelerNameKey(traveler.name),
    ) ?? null;

/** Ghép từng id của scenario.travelers cần tách với hành khách và vé FLIGHT trong Retrieve trước khi tách */
export const divideTravelersOf = (
    booking: BookingRetrieveResponse,
    travelers: TravelerData[],
    travelerIds: string[],
): DivideTraveler[] =>
    travelerIds.map((id) => {
        const traveler = travelers.find((t) => t.id === id);
        if (!traveler) throw new Error(`[DivideFlow] divideOptions points to traveler "${id}" which is not in the scenario`);
        return {
            traveler,
            booking: bookingTravelerOf(booking, traveler),
            tickets: flightTicketNumbersOfTraveler(booking, travelers, traveler),
        };
    });

/**
 * Hành khách sang PNR mới: các khách đã chọn + em bé đi kèm người lớn đã chọn (associatedAdultId), không trùng.
 * Request chỉ gửi khách đã chọn; danh sách này dùng để kiểm PNR cũ / mới sau khi tách
 */
export const movedTravelersOf = (
    booking: BookingRetrieveResponse,
    travelers: TravelerData[],
    selected: DivideTraveler[],
): DivideTraveler[] => {
    const ids = selected.map(({ traveler }) => traveler.id);
    const infantIds = travelers
        .filter((t) => t.associatedAdultId && ids.includes(t.associatedAdultId) && !ids.includes(t.id))
        .map((t) => t.id);
    return [...selected, ...divideTravelersOf(booking, travelers, infantIds)];
};

/** Khoá tên (sắp xếp) của mọi hành khách trong một booking, để so danh sách hành khách giữa hai PNR */
export const travelerKeysOf = (booking: { travelers?: TravelerInfo[] | null }): string[] =>
    (booking.travelers ?? []).map((t) => `${t.travelerType ?? '-'} ${travelerNameKey(t.name)}`).sort();

/** Khoá tên của hành khách scenario, cùng dạng travelerKeysOf */
export const scenarioTravelerKeyOf = ({ travelerType, name }: TravelerData): string =>
    `${travelerType} ${travelerNameKey(name)}`;
