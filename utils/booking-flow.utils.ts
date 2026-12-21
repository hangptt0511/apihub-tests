import { expect } from '@playwright/test';
import type * as CP_MODELS from '../models/confirm-price.model';
import type { SuccessBooking, TravelerInfo } from '../models/flight-order.model';
import { IDENTITY_DOCUMENT_PROVIDERS, MEMBERSHIP_INFO_PROVIDERS } from '../models/enums';
import { futureDate } from '../data/flight-search.data';
import { same, toArray } from './flight.utils';
import type { ApiResponse, CreatedBookingRef } from '../core/types';
import type { SeatSelection } from '../models/seat-offer.model';
import type { AncillaryOffer, AncillaryOfferResponse, AncillarySelection } from '../models/ancillary-offer.model';
import { TEST_CONTACT, hasTemplateVar, missingVarMessage, resolveTemplate, Leg } from '../data/booking.data';
import type {
    AncillaryOfferData,
    BookingScenario,
    SeatOfferData,
    TemplateVars,
    TravelerData,
} from '../data/booking.data';

/** Giấy tờ mặc định cho provider bắt buộc documents (IDENTITY_DOCUMENT_PROVIDERS). Đổi documentType theo giá trị API chấp nhận */
const DEFAULT_DOCUMENT = { documentType: 'PASSPORT', issuanceCountry: 'VN' } as const;

/** Một passport giả cho hành khách: số giả, mỗi khách một số, hết hạn sau 5 năm (specs/flows/booking.md mục 3) */
export const identityDocumentOf = (t: TravelerData): CP_MODELS.IdentityDocument => ({
    documentType: DEFAULT_DOCUMENT.documentType,
    expiryDate: futureDate(365 * 5),
    issuanceCountry: DEFAULT_DOCUMENT.issuanceCountry,
    documentNumber: `B${1000000 + Number(t.id)}`,
});

// =====================================================================
// HÀNH KHÁCH + LIÊN HỆ
// =====================================================================

/**
 * TravelerData -> request.
 * Dùng TravelerInfo vì Traveler của confirm-price.model chưa có associatedAdultId
 * (nên thêm field này vào Traveler rồi đổi kiểu trả về).
 */
export function toTraveler(t: TravelerData): TravelerInfo {
    return {
        id: t.id,
        dateOfBirth: t.dateOfBirth,
        travelerType: t.travelerType,
        gender: t.gender,
        name: { ...t.name },
        documents: [],
        ...(t.associatedAdultId ? { associatedAdultId: t.associatedAdultId } : {}),
        ...(t.contactEmail ? { contactEmail: t.contactEmail } : {}),
        ...(t.contactPhone ? { contactPhone: t.contactPhone } : {}),
    };
}

/**
 * Hành khách cho Confirm price (Create booking dùng lại): có chuyến thuộc MEMBERSHIP_INFO_PROVIDERS thì thêm membershipInfos rỗng;
 * có chuyến thuộc IDENTITY_DOCUMENT_PROVIDERS thì mọi hành khách gửi 1 giấy tờ (identityDocumentOf)
 */
export const travelersForTrips = (travelers: TravelerData[], trips: { provider?: string | null }[]): TravelerInfo[] => {
    const hasProvider = (list: readonly string[]) => trips.some((t) => list.includes(t.provider ?? ''));
    const needsMembership = hasProvider(MEMBERSHIP_INFO_PROVIDERS);
    const needsDocuments = hasProvider(IDENTITY_DOCUMENT_PROVIDERS);
    return travelers.map((t) => ({
        ...toTraveler(t),
        ...(needsDocuments && { documents: [identityDocumentOf(t)] }),
        ...(needsMembership && { membershipInfos: [] }),
    }));
};

/** Người liên hệ lấy theo người lớn đầu tiên */
export function buildContact(adult: TravelerData): CP_MODELS.Contact {
    return {
        addresseeName: { ...adult.name },
        phones: [{ number: TEST_CONTACT.contactPhone }],
        emailAddress: TEST_CONTACT.contactEmail,
    };
}

// =====================================================================
// PLACEHOLDER -> BIẾN
// =====================================================================

/** Số lớn nhất N trong các placeholder {{<prefix>N}} của data, 0 nếu không có */
export const maxVarIndex = (data: unknown, prefix: string): number => {
    const re = new RegExp(`\\{\\{${prefix}(\\d+)\\}\\}`, 'g');
    const indexes = [...JSON.stringify(data ?? []).matchAll(re)].map((m) => Number(m[1]));
    return Math.max(0, ...indexes);
};

/**
 * Dịch vụ scenario cần ở chặng `leg` mà response Ancillary không có (theo category + loại hành khách).
 * Mỗi nhóm (món, loại hành khách) thiếu một message, ví dụ "No meal found for child at departure leg",
 * "Only 1 meal found for adult at departure leg, need 2".
 * Xác định chặng qua placeholder {{ancillarySessionKey<leg>N}} chứ không qua tripIndex,
 * vì hãng gộp multi city (9G) đã dồn tripIndex của mọi add-on về 1.
 */
export function missingAncillaries(data: AncillaryOfferData[] | undefined, vars: TemplateVars, leg: Leg): string[] {
    const ofLeg = new RegExp(`^\\{\\{ancillarySessionKey${leg}\\d+\\}\\}$`);
    /** mealIdD2_CHILD → prefix mealIdD, số 2, hậu tố _CHILD */
    const idVar = /^\{\{((?:baggageId|mealId)(?:D|R|F\d))(\d+)(_(?:ADULT|CHILD|INFANT))?\}\}$/;

    // Số món cần lớn nhất của từng nhóm prefix + hậu tố
    const need = new Map<string, { prefix: string; suffix: string; need: number }>();
    for (const a of data ?? []) {
        if (!ofLeg.test(a.ancillarySessionKey)) continue;
        const m = idVar.exec(a.id);
        if (!m) continue;
        const [, prefix, n, suffix = ''] = m;
        const group = need.get(prefix + suffix) ?? { prefix, suffix, need: 0 };
        group.need = Math.max(group.need, Number(n));
        need.set(prefix + suffix, group);
    }

    const messages: string[] = [];
    for (const { prefix, suffix, need: count } of need.values()) {
        let found = 0;
        while (found < count && hasTemplateVar(vars, `${prefix}${found + 1}${suffix}`)) found++;
        if (found < count) messages.push(missingVarMessage(`${prefix}1${suffix}`, { found, need: count }));
    }
    return messages;
}

/**
 * Dịch vụ scenario mua ở lần gọi Ancillary thứ `call` của chặng: request đã thay placeholder + offer tương ứng trong response.
 * Ghép theo id, trùng id thì ưu tiên offer cùng itinerary (offer gộp nhiều chặng). Không thấy thì offer = undefined.
 */
export function purchasedAncillaries(
    scenario: BookingScenario,
    leg: Leg,
    call: number,
    vars: TemplateVars,
    data: AncillaryOfferResponse,
): { request: AncillaryOfferData; offer?: AncillaryOffer }[] {
    return (scenario.ancillaryOfferRequests ?? [])
        .filter((a) => a.ancillarySessionKey === `{{ancillarySessionKey${leg}${call}}}`)
        .map((a) => {
            const request = resolveTemplate(a, vars);
            const matches = (data.ancillaryOffers ?? []).filter((o) => same(o?.id, request.id));
            return { request, offer: matches.find((o) => same(o.itineraryId, request.itineraryId)) ?? matches[0] };
        });
}

/** Biến của Seat Offer theo chặng: seatSessionKeyD1, rowNumberD1, columnIdD1, segmentIdD1, itineraryIdD1 (R cho chặng về) */
export function seatVars(seatSessionKey: string, seats: SeatSelection[], leg: Leg): TemplateVars {
    const vars: TemplateVars = { [`seatSessionKey${leg}1`]: seatSessionKey };
    seats.forEach((s) => {
        vars[`rowNumber${leg}${s.seatIndex}`] = s.rowNumber;
        vars[`columnId${leg}${s.seatIndex}`] = s.columnId;
        vars[`segmentId${leg}${s.seatIndex}`] = s.segmentId;
        vars[`itineraryId${leg}${s.seatIndex}`] = s.itineraryId;
    });
    return vars;
}

/**
 * Lưu tất cả offer đã chọn:
 * - travelerType có giá trị: baggageId{leg}1_CHILD, mealId{leg}2_ADULT...
 * - travelerType null (dùng chung): baggageId{leg}1, mealId{leg}1...
 *   resolveTemplate (getTemplateVar) tự dùng biến này khi thiếu biến có hậu tố loại.
 * Số thứ tự tính riêng cho từng (category, loại).
 */
export function ancillaryVars(items: AncillarySelection[], leg: Leg): TemplateVars {
    const vars: TemplateVars = {};
    const counters = new Map<string, number>();

    const put = (category: string, prefix: string) => {
        for (const item of items.filter((a) => a.category === category)) {
            const type = item.travelerType ? String(item.travelerType) : '';
            const key = `${prefix}:${type}`;
            const n = (counters.get(key) ?? 0) + 1;
            counters.set(key, n);
            vars[`${prefix}${n}${type ? `_${type}` : ''}`] = item.id;
        }
    };

    put('BAGGAGE', `baggageId${leg}`);
    put('MEAL', `mealId${leg}`);
    return vars;
}

// =====================================================================
// GHẾ + DỊCH VỤ -> REQUEST
// =====================================================================

export function resolveSeatRequests(
    data: SeatOfferData[] | undefined,
    vars: TemplateVars,
): CP_MODELS.SeatOfferRequest[] {
    return resolveTemplate(data ?? [], vars).map((s) => ({ ...s, rowNumber: Number(s.rowNumber) }));
}

export function resolveAncillaryRequests(
    data: AncillaryOfferData[] | undefined,
    vars: TemplateVars,
): CP_MODELS.AncillaryOfferRequest[] {
    return resolveTemplate(data ?? [], vars);
}

type FlightOfferRequest = CP_MODELS.ConfirmPriceRequest['flightOfferRequests'][number];

/**
 * Gắn ghế và dịch vụ của scenario vào flightOfferRequest tương ứng với chặng (itineraryId).
 * Mỗi chặng là một flightOfferRequest, itineraryId "1" ứng với phần tử đầu, "2" với phần tử thứ hai.
 * Nếu request chỉ có một flightOfferRequest (offer gộp cả hai chặng) thì gắn hết vào đó.
 */
export function attachAddOns(
    request: CP_MODELS.ConfirmPriceRequest,
    scenario: BookingScenario,
    vars: TemplateVars,
    /**
     * Chặng có trong request, theo thứ tự (booking flow retry chỉ đặt lại chặng lỗi).
     * Bỏ trống = mọi chặng của scenario. Add-on của chặng khác bị bỏ qua.
     */
    tripIndexes?: number[],
): void {
    const requests = request.flightOfferRequests;

    /** flightOfferRequest của chặng. Nếu offer gộp cả hai chặng (chỉ có 1 flightOfferRequest) thì gắn hết vào đó */
    const targetOf = (tripIndex: number): FlightOfferRequest => {
        const position = tripIndexes ? tripIndexes.indexOf(tripIndex) : tripIndex - 1;
        const target = requests.length === 1 ? requests[0] : requests[position];
        if (!target) {
            throw new Error(
                `Add-on belongs to trip ${tripIndex} but ConfirmPrice has only ${requests.length} flightOfferRequest`,
            );
        }
        return target;
    };

    /** Nhóm add-on theo flightOfferRequest đích, giữ nguyên thứ tự trong data và bỏ tripIndex trước khi gửi */
    const groupByTrip = <T extends { tripIndex?: number }>(items: T[] = []) => {
        const groups = new Map<FlightOfferRequest, Omit<T, 'tripIndex'>[]>();
        for (const { tripIndex = 1, ...addOn } of items) {
            if (tripIndexes && !tripIndexes.includes(tripIndex)) continue;
            const target = targetOf(tripIndex);
            groups.set(target, [...(groups.get(target) ?? []), addOn]);
        }
        return groups;
    };

    for (const [fo, seats] of groupByTrip(scenario.seatOfferRequests)) {
        fo.seatOfferRequests = resolveSeatRequests(seats, vars);
    }
    for (const [fo, ancillaries] of groupByTrip(scenario.ancillaryOfferRequests)) {
        fo.ancillaryOfferRequests = resolveAncillaryRequests(ancillaries, vars);
    }
}

// =====================================================================
// CLEANUP
// =====================================================================

/**
 * Booking đã tạo (có PNR) trong response Create booking, kèm hãng để gọi huỷ khi cleanup.
 * Hãng lấy từ booking.airline, thiếu thì lấy selectedValidatingAirlineCode của flightInfo đầu tiên.
 * Đọc thẳng response (chưa qua validator) để đăng ký cleanup trước mọi assert.
 */
export function createdBookingsOf(res: ApiResponse<SuccessBooking>): CreatedBookingRef[] {
    if (res.result !== 'Succeeded') return [];
    return (res.data?.bookings ?? [])
        .filter((b) => !!b.pnrNumber?.trim())
        .map((b) => ({
            pnrNumber: b.pnrNumber!.trim(),
            airline: b.airline?.trim() || toArray(b.flightInfo)[0]?.selectedValidatingAirlineCode || '',
        }));
}

// =====================================================================
// SCENARIO KỲ VỌNG LỖI
// =====================================================================

/**
 * Scenario kỳ vọng lỗi (expectedStatus != 200): API vừa gọi trả đúng status đó thì flow dừng tại đây.
 * Chưa trả lỗi thì flow chạy tiếp, nếu chạy hết mà không lỗi thì test báo fail ở cuối.
 */
export function stopsAtExpectedError(
    step: string,
    res: ApiResponse<unknown>,
    expectedStatus: number,
): boolean {
    if (expectedStatus === 200 || Number(res.status) !== expectedStatus) return false;

    expect.soft(res.result, `[${step}] result must be "Failed"`).toBe('Failed');
    return true;
}