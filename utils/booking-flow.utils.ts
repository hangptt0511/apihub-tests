// utils/booking-flow.utils.ts
import { expect } from '@playwright/test';
import type * as CP_MODELS from '../models/confirm-price.model';
import type { TravelerInfo } from '../models/flight-order.model';
import type { ApiResponse } from '../core/types';
import type { SeatSelection } from '../models/seat-offer.model';
import type { AncillarySelection } from '../models/ancillary-offer.model';
import { TEST_CONTACT, resolveTemplate, Leg } from '../data/booking.data';
import type {
    AncillaryOfferData,
    BookingScenario,
    SeatOfferData,
    TemplateVars,
    TravelerData,
} from '../data/booking.data';

/** Giấy tờ mặc định cho mọi hành khách. Đổi documentType theo giá trị API chấp nhận */
const DEFAULT_DOCUMENT = { documentType: 'PASSPORT', issuanceCountry: 'VN' };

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
        documents: [
            // {
            //     documentType: DEFAULT_DOCUMENT.documentType,
            //     expiryDate: futureDate(365 * 5),
            //     issuanceCountry: DEFAULT_DOCUMENT.issuanceCountry,
            //     number: `B${1000000 + Number(t.id)}`,   // mỗi hành khách một số khác nhau
            // },
        ],
        ...(t.associatedAdultId ? { associatedAdultId: t.associatedAdultId } : {}),
        ...(t.contactEmail ? { contactEmail: t.contactEmail } : {}),
        ...(t.contactPhone ? { contactPhone: t.contactPhone } : {}),
    };
}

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

/** Biến của Ancillary Offer: baggageIdS1.., mealIdS1.. (đánh số theo thứ tự trong từng category) */
export function ancillaryVars(items: AncillarySelection[], leg: Leg): TemplateVars {
    const vars: TemplateVars = {};
    const put = (category: string, prefix: string) =>
        items
            .filter((a) => a.category === category)
            .forEach((a, i) => {
                vars[`${prefix}${i + 1}`] = a.id;
            });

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
): void {
    const requests = request.flightOfferRequests;

    /** flightOfferRequest của chặng. Nếu offer gộp cả hai chặng (chỉ có 1 flightOfferRequest) thì gắn hết vào đó */
    const targetOf = (tripIndex: number): FlightOfferRequest => {
        const target = requests.length === 1 ? requests[0] : requests[tripIndex - 1];
        if (!target) {
            throw new Error(
                `Add-on thuộc chặng ${tripIndex} nhưng ConfirmPrice chỉ có ${requests.length} flightOfferRequest`,
            );
        }
        return target;
    };

    /** Nhóm add-on theo flightOfferRequest đích, giữ nguyên thứ tự trong data và bỏ tripIndex trước khi gửi */
    const groupByTrip = <T extends { tripIndex?: number }>(items: T[] = []) => {
        const groups = new Map<FlightOfferRequest, Omit<T, 'tripIndex'>[]>();
        for (const { tripIndex = 1, ...addOn } of items) {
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

    expect.soft(res.result, `[${step}] result phải là "Failed"`).toBe('Failed');
    return true;
}