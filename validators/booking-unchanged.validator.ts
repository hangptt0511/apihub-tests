import { expect } from '@playwright/test';
import type { BookingRetrieveResponse } from '../models/booking-retrieve.model';
import { flightKeysOf } from '../utils/flight.utils';
import { snapshotOfFlightInfos } from '../utils/price.util';
import { expectFlightsMatch } from './flight-match.validator';
import { expectPricesMatch } from './price-match.validator';

/** Booking giữ nguyên sau khi đổi / hoàn vé báo lỗi: trạng thái, chuyến bay và giá giống Retrieve trước đó */
export function expectBookingUnchanged(tag: string, before: BookingRetrieveResponse, after: BookingRetrieveResponse): void {
    expect.soft(after.status, `${tag} status: (${after.status}) != before (${before.status})`).toBe(before.status);
    const expectedFlights = flightKeysOf(before.flightInfo).map((key, i) => ({ label: `itinerary ${i + 1}`, key }));
    expectFlightsMatch(tag, flightKeysOf(after.flightInfo), 'before', expectedFlights);
    expectPricesMatch(tag, snapshotOfFlightInfos(after.flightInfo), 'before', snapshotOfFlightInfos(before.flightInfo), { detailed: true });
}
