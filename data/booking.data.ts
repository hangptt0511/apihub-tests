import {
    AncillaryCategory,
    FULL_REFUND_PROVIDERS,
    FULL_VOID_AIRLINES,
    Gender,
    INFANT_SEAT_AIRLINES,
    INFANT_SEAT_TYPE,
    ITINERARY_EXCHANGE_AIRLINES,
    NameTitle,
    TravelerType,
    type ExchangeScope,
    type SeatType,
} from '../models/enums';
import { withIds } from '../utils/data/test-data.util';
import type { ExpectedResponse } from '../core/types';
import type { IsOldPnr } from '../models/rebook.model';
import { futureDate, validateError } from './flight-search.data';
import { createFamily, pickRandom, type Family } from './random-name.data';

/**
 * Option của test sinh từ scenario: tag, và annotation lý do skip (hiện trong HTML report).
 * Không dùng type 'skip': test.skip đã tự thêm annotation 'skip' (không có lý do), trùng type thì report hiện 2 dòng
 */
export const testDetailsOf = (scenario: BookingScenario) => ({
    tag: scenario.tags,
    annotation: scenario.skipReason ? [{ type: 'not supported', description: scenario.skipReason }] : [],
});

/* ------------------------------------------------------------------ */
/* Kiểu dữ liệu                                                        */
/* ------------------------------------------------------------------ */

/**
 * Loại booking cần test (khác MODELS.TripType của API vì có thêm multi provider):
 * OW = one way, RT = round trip, MP_RT = multi provider round trip, MC = multi city
 */
export type BookingType = 'OW' | 'RT' | 'MP_RT' | 'MC';

export interface TravelerData {
    id: string;
    /** YYYY-MM-DD */
    dateOfBirth: string;
    travelerType: TravelerType;
    gender: Gender;
    name: { title: NameTitle; firstName: string; lastName: string };
    /** Chỉ INFANT có giá trị: id của người lớn đi kèm */
    associatedAdultId: string | null;
    contactEmail?: string;
    contactPhone?: string;
}

/** Giá trị cố định, hoặc placeholder "{{tên_biến}}" lấy từ response của API trước (xem resolveTemplate) */
export type Templated<T> = T | `{{${string}}}`;

/** Ghế muốn chọn. seatSessionKey, rowNumber, columnId, segmentId lấy từ response Seat Offer */
export interface SeatOfferData {
    seatSessionKey: string;
    /** Sau khi resolveTemplate sẽ là số */
    rowNumber: Templated<number>;
    columnId: string;
    travelerId: string;
    itineraryId: string;
    segmentId: string;
    /** Vị trí flightOfferRequest chứa ghế này (1 = chặng đi, 2 = chặng về). Chỉ dùng để gắn vào ConfirmPrice, không gửi lên API. Mặc định 1 */
    tripIndex?: number;
}

/** Dịch vụ phụ trợ muốn mua. ancillarySessionKey và id lấy từ response Ancillary Offer */
export interface AncillaryOfferData {
    ancillarySessionKey: string;
    id: string;
    category: AncillaryCategory;
    travelerId: string;
    itineraryId: string;
    /** Không có trong tài liệu ConfirmPrice đã gửi, giữ theo data gốc */
    segmentId: string;
    quantity?: number;
    /** Vị trí flightOfferRequest chứa ghế này (1 = chặng đi, 2 = chặng về). Chỉ dùng để gắn vào ConfirmPrice, không gửi lên API. Mặc định 1 */
    tripIndex?: number;
}

/** Điểm đi / đến của một chặng; ngày bay vẫn theo tuyến mặc định của loại booking */
export interface RoutePoint {
    originLocationCode: string;
    destinationLocationCode: string;
}

/** Hạng của chuyến mới chọn ở bước 7 của exchange flow, so với hạng đã đặt */
export type NewFareClass = 'notLower' | 'higher' | 'lower';

/** Tuỳ chọn riêng của một case exchange flow. Bỏ trống = đổi đúng phạm vi hãng hỗ trợ, hạng mới >= hạng cũ */
export interface ExchangeOptions {
    /** Ép phạm vi đổi vé gửi lên (negative: sai với phạm vi hãng hỗ trợ) */
    scope?: ExchangeScope;
    /** Chỉ đặt chuyến nối: booking 1 segment thì đổi segment hay đổi itinerary là như nhau */
    connectingOnly?: boolean;
    /** Chỉ đặt hạng không được đổi (EXCHANGE_FARE_CLASSES, upgradeAllowed = false); bước 7 không lọc hạng */
    blockedClassOnly?: boolean;
    /** Hạng của chuyến mới ở bước 7, mặc định 'notLower'. 'higher' / 'lower': không có chuyến phù hợp thì skip */
    newFareClass?: NewFareClass;
    /**
     * Negative: lỗi kỳ vọng ở Exchange pricing (blockedClassOnly thì nhận cả lỗi ở Flight search by PNR).
     * Flow dừng sau lỗi, không đổi vé thật
     */
    expectedError?: ExpectedResponse;
}

/**
 * Vé cần hoàn / void trong refund flow và void flow: ALL = mọi vé FLIGHT của booking,
 * PARTIAL = chỉ vé của các hành khách trong travelerIds (id của scenario.travelers), vé của khách khác giữ nguyên
 */
export type TicketSelection = { scope: 'ALL' } | { scope: 'PARTIAL'; travelerIds: string[] };

/** Cách void vé của void flow */
export interface VoidOptions {
    selection: TicketSelection;
    /** true: huỷ luôn PNR sau khi void */
    cancelPnr: boolean;
}

/** Hành khách cần tách ra PNR mới trong divide flow */
export interface DivideOptions {
    /** Id của scenario.travelers gửi lên; người lớn có em bé chỉ gửi id người lớn, em bé tự đi theo */
    travelerIds: string[];
    /**
     * Negative case (tách riêng em bé): API phải báo lỗi (4xx, result Failed), booking giữ nguyên.
     * Chưa biết mã lỗi nên không kiểm error.code (specs/flows/divide.md Q8)
     */
    expectFailure?: boolean;
}

/** Cách đặt lại booking của rebook flow */
export interface RebookOptions {
    /** Booking gốc xuất vé luôn (TICKETED) hay giữ chỗ (HOLD) */
    issueTicket: boolean;
    /** isOldPnr gửi lên Rebook pricing / Rebook; hiện chỉ test "false" (specs/flows/rebook.md mục 1) */
    isOldPnr: IsOldPnr;
}

export interface BookingScenario {
    /** OW_01, RT_02... do withIds gán ở cuối, dùng để tra log */
    id: string;
    /** Duy nhất trong toàn mảng, dùng làm tên test */
    name: string;
    adult: number;
    child: number;
    infant: number;
    /** Mã hãng bay dùng cho request Search. Case provider GDS dùng mã nhóm 'INTL', không phải hãng của offer trả về */
    airlines: string[];
    /** Chỉ chọn offer của provider này (offer.provider), ví dụ '1G', không lọc theo hãng. Bỏ trống = lọc theo airlines */
    provider?: string;
    /** Chỉ chọn offer có isNdc bằng giá trị này, đi kèm `provider`. Bỏ trống = không lọc */
    isNdc?: boolean;
    /** Tuyến bay riêng, phần tử i ứng với chặng i + 1. Bỏ trống = tuyến mặc định theo loại booking */
    route?: RoutePoint[];
    expectedStatus: number;
    /** Lỗi kỳ vọng ở bước Search. Có giá trị thì flow kiểm lỗi rồi dừng ngay sau Search */
    expectedResponse?: ExpectedResponse;
    travelers: TravelerData[];
    /** Ghế muốn chọn, nằm trong flightOfferRequests của ConfirmPrice */
    seatOfferRequests?: SeatOfferData[];
    /** Dịch vụ phụ trợ (hành lý, suất ăn...) muốn mua */
    ancillaryOfferRequests?: AncillaryOfferData[];
    bookingType?: BookingType;
    /** Tuỳ chọn của exchange flow (hạng vé, chuyến nối, negative). Booking vẫn tạo bình thường nên expectedStatus = 200 */
    exchangeOptions?: ExchangeOptions;
    /** Chỉ dùng cho refund flow. Bỏ trống = chọn ngẫu nhiên 1 hoặc nhiều vé */
    refundSelection?: TicketSelection;
    /** Negative case của refund flow: lỗi kỳ vọng ở Refund pricing, flow dừng sau bước này. Booking vẫn tạo bình thường */
    refundExpectedPricingError?: ExpectedResponse;
    /** Chỉ dùng cho void flow: vé cần void và có huỷ luôn PNR không */
    voidOptions?: VoidOptions;
    /** Negative case của void flow: lỗi kỳ vọng ở Void ticket, booking phải giữ nguyên. Booking vẫn tạo bình thường */
    voidExpectedError?: ExpectedResponse;
    /** Chỉ dùng cho divide flow: hành khách cần tách ra PNR mới */
    divideOptions?: DivideOptions;
    /** Chỉ dùng cho rebook flow: trạng thái booking gốc và isOldPnr */
    rebookOptions?: RebookOptions;
    /** Ví dụ ['@smoke', '@RT', '@VJ'], dùng cho --grep và option tag của test */
    tags?: string[];
    /** Có giá trị thì spec khai báo test.skip, report hiện Skipped kèm lý do (tiếng Anh). Xoá để mở lại case */
    skipReason?: string;
}

/** Scenario trước khi gán id, các hàm build trả về kiểu này */
type BookingScenarioDraft = Omit<BookingScenario, 'id'>;

/* ------------------------------------------------------------------ */
/* Ngày sinh tính theo ngày bay                                        */
/* ------------------------------------------------------------------ */

/** Ngày bay mặc định trong data Search là futureDate(30) */
const DAYS_TO_DEPARTURE = 30;

/**
 * Ngày sinh để đến ngày bay hành khách đúng `years` tuổi `months` tháng
 * (cộng thêm 15 ngày để không rơi đúng ngày sinh nhật).
 * Ngày sinh cố định sẽ làm test sai dần theo thời gian, ví dụ em bé tròn 2 tuổi.
 */
const birthDateAtDeparture = (years: number, months = 0): string =>
    futureDate(DAYS_TO_DEPARTURE - 15 - Math.round(years * 365.25 + months * 30.44));

/* ------------------------------------------------------------------ */
/* Hành khách mẫu                                                      */
/* Tên và họ lấy từ `family` (cùng họ, tên không trùng trong gia đình)  */
/* ------------------------------------------------------------------ */

const { ADULT, CHILD, INFANT } = TravelerType;

/** Người lớn chính (id "1") */
const makePrimaryAdult = (family: Family): TravelerData => ({
    id: '1',
    dateOfBirth: '1985-02-02',
    travelerType: ADULT,
    gender: Gender.MALE,
    name: { title: NameTitle.MR, ...family.nameFor(Gender.MALE) },
    associatedAdultId: null,
});

/** Người lớn thứ hai (id "2", ngay sau người lớn chính) trong nhóm có 2 người lớn */
const makeSecondAdult = (family: Family): TravelerData => ({
    id: '2',
    dateOfBirth: '1990-05-05',
    travelerType: ADULT,
    gender: Gender.MALE,
    name: { title: NameTitle.MR, ...family.nameFor(Gender.MALE) },
    associatedAdultId: null,
});

const makeChild = (id: string, family: Family, birthDate: string): TravelerData => ({
    id,
    dateOfBirth: birthDate,
    travelerType: CHILD,
    gender: Gender.FEMALE,
    name: { title: NameTitle.MISS, ...family.nameFor(Gender.FEMALE) },
    associatedAdultId: null,
});

const makeInfant = (
    id: string,
    family: Family,
    gender: Gender,
    birthDate: string,
    accompanyingAdultId = '1',
): TravelerData => ({
    id,
    dateOfBirth: birthDate,
    travelerType: INFANT,
    gender,
    name: { title: gender === Gender.MALE ? NameTitle.MSTR : NameTitle.MISS, ...family.nameFor(gender) },
    associatedAdultId: accompanyingAdultId, // id người lớn đi kèm, mặc định "1"
});

/** Thông tin liên hệ của hành khách. Không để email cá nhân thật trong repo */
export const TEST_CONTACT = {
    contactEmail: process.env.TEST_CONTACT_EMAIL ?? 'qa.test@example.com',
    contactPhone: '0900000003',
};

export const withContact = (traveler: TravelerData): TravelerData => ({ ...traveler, ...TEST_CONTACT });

/* ------------------------------------------------------------------ */
/* Các tổ hợp hành khách (khai báo một lần, dùng cho mọi hãng)         */
/* travelers() chạy mỗi lần buildScenario() nên mỗi scenario có gia đình riêng */
/*                                                                      */
/* Quy tắc id: đánh số liên tục từ "1" theo thứ tự ADULT → CHILD → INFANT. */
/* Ví dụ 2 adt + 1 chd + 1 inf: 1 ADULT, 2 ADULT, 3 CHILD, 4 INFANT.      */
/* Add-on (pick, buildBagOffers, buildMealOffers) trỏ travelerId theo quy tắc này. */
/* ------------------------------------------------------------------ */

const TRAVELER_ORDER: TravelerType[] = [ADULT, CHILD, INFANT];

/**
 * Kiểm quy tắc id của travelers: thứ tự ADULT → CHILD → INFANT, id = "1", "2"... liên tục.
 * Sai thì throw lúc dựng scenario (trước khi chạy test), không gửi data sai lên API.
 */
const assertTravelerOrder = (comboName: string, travelers: TravelerData[]): TravelerData[] => {
    travelers.forEach((t, i) => {
        const prev = travelers[i - 1];
        if (prev && TRAVELER_ORDER.indexOf(t.travelerType) < TRAVELER_ORDER.indexOf(prev.travelerType)) {
            throw new Error(`Combo "${comboName}": traveler ${t.id} (${t.travelerType}) must come after ${prev.travelerType}, order is ADULT → CHILD → INFANT`);
        }
        if (t.id !== String(i + 1)) {
            throw new Error(`Combo "${comboName}": traveler at position ${i + 1} (${t.travelerType}) must have id "${i + 1}", got "${t.id}"`);
        }
    });
    return travelers;
};

interface TravelerCombo {
    name: string;
    adult: number;
    child: number;
    infant: number;
    travelers: () => TravelerData[];
    /** Mặc định 200. Có expectedResponse thì lấy theo expectedResponse.status */
    expectedStatus?: number;
    /** Case sai nghiệp vụ: lỗi kỳ vọng ở bước Search */
    expectedResponse?: ExpectedResponse;
}

const TRAVELER_COMBOS = {
    oneAdult: {
        name: '1 adt',
        adult: 1, child: 0, infant: 0,
        travelers: () => {
            const family = createFamily();
            return [makePrimaryAdult(family)];
        },
    },
    twoAdults: {
        name: '2 adt',
        adult: 2, child: 0, infant: 0,
        travelers: () => {
            const family = createFamily();
            return [makePrimaryAdult(family), makeSecondAdult(family)];
        },
    },
    adultChild: {
        name: '1 adt + 1 chd',
        adult: 1, child: 1, infant: 0,
        travelers: () => {
            const family = createFamily();
            return [makePrimaryAdult(family), makeChild('2', family, birthDateAtDeparture(8))];
        },
    },
    adultChildInfant: {
        name: '1 adt + 1 chd + 1 inf',
        adult: 1, child: 1, infant: 1,
        travelers: () => {
            const family = createFamily();
            return [
                makePrimaryAdult(family),
                makeChild('2', family, birthDateAtDeparture(8)),
                makeInfant('3', family, Gender.MALE, birthDateAtDeparture(0, 8)),
            ];
        },
    },
    adultTwoYoungChildrenInfant: {
        name: '1 adt + 2 chd under 6 + 1 inf',
        adult: 1, child: 2, infant: 1,
        travelers: () => {
            const family = createFamily();
            return [
                makePrimaryAdult(family),
                makeChild('2', family, birthDateAtDeparture(3)),
                makeChild('3', family, birthDateAtDeparture(2, 5)),
                makeInfant('4', family, Gender.MALE, birthDateAtDeparture(0, 8)),
            ];
        },
    },
    twoAdultsChildInfant: {
        name: '2 adt + 1 chd + 1 inf',
        adult: 2, child: 1, infant: 1,
        travelers: () => {
            const family = createFamily();
            return [
                makePrimaryAdult(family),
                makeSecondAdult(family),
                makeChild('3', family, birthDateAtDeparture(8)),
                // em bé đi cùng người lớn thứ hai (id "2")
                makeInfant('4', family, Gender.MALE, birthDateAtDeparture(0, 8), '2'),
            ];
        },
    },
    /** Sai nghiệp vụ: infant nhiều hơn adult, kỳ vọng Search trả 400 VALIDATE_ERROR */
    tooManyInfants: {
        name: '1 adt + 2 chd + 2 inf',
        adult: 1, child: 2, infant: 2,
        travelers: () => {
            const family = createFamily();
            return [
                makePrimaryAdult(family),
                makeChild('2', family, birthDateAtDeparture(8)),
                makeChild('3', family, birthDateAtDeparture(7)),
                makeInfant('4', family, Gender.MALE, birthDateAtDeparture(0, 8)),
                makeInfant('5', family, Gender.FEMALE, birthDateAtDeparture(0, 4)),
            ];
        },
        expectedResponse: validateError(['INFANT_EXCEEDS_ADULT']),
    },
} satisfies Record<string, TravelerCombo>;
;

/** buildAncillaryOffer(sessionKey, travelerId, id, category, quantity, segmentId = '1', itineraryId = '1') */
const buildAncillaryOffer = (
    ancillarySessionKey: string,
    travelerId: string,
    id: string,
    category: AncillaryCategory,
    quantity: number,
    segmentId = '1',
    itineraryId = '1',
): AncillaryOfferData => ({ ancillarySessionKey, id, category, travelerId, itineraryId, segmentId, quantity });

/** Biến lấy từ response các API trước, ví dụ { seatSessionKeyS1: '...', rowNumberS1: 12 } */
export type TemplateVars = Record<string, string | number>;

const TRAVELER_SUFFIX = /_(ADULT|CHILD|INFANT)$/;

const TRAVELER_LABEL: Record<string, string> = { ADULT: 'adult', CHILD: 'child', INFANT: 'infant' };

/** Nhãn chặng, dùng cho tên scenario multi city và message thiếu biến */
export const LEG_LABEL: Record<Leg, string> = {
    D: 'departure leg',
    R: 'return leg',
    F1: '1st flight',
    F2: '2nd flight',
    F3: '3rd flight',
};
const ANCILLARY_LABEL: Record<string, string> = { baggageId: 'baggage', mealId: 'meal' };

/** baggageIdF31_CHILD → { kind: 'baggageId', leg: 'F3', type: 'CHILD' } */
const ANCILLARY_VAR = /^(baggageId|mealId)(D|R|F\d)\d+(?:_(ADULT|CHILD|INFANT))?$/;

/**
 * Message khi thiếu biến (tiếng Anh, theo quyết định của người dùng).
 * Biến ancillary: chỉ nói thiếu món gì, cho ai, ở chặng nào; khối log đã có tên bước nên không in tên biến.
 * Có `count` và đã tìm được ít nhất một món: báo tìm được bao nhiêu, cần bao nhiêu.
 */
export const missingVarMessage = (key: string, count?: { found: number; need: number }): string => {
    const m = ANCILLARY_VAR.exec(key);
    if (!m) {
        return `Missing variable "{{${key}}}": take the value from a previous API response and pass it into vars`;
    }
    const [, kind, leg, type] = m;
    const who = type ? ` for ${TRAVELER_LABEL[type]}` : '';
    const where = `at ${LEG_LABEL[leg as Leg] ?? leg}`;
    if (count && count.found > 0) {
        return `Only ${count.found} ${ANCILLARY_LABEL[kind]} found${who} ${where}, need ${count.need}`;
    }
    return `No ${ANCILLARY_LABEL[kind]} found${who} ${where}`;
};

/** Có biến `key` không; offer dùng chung (travelerType null) được lưu không có hậu tố loại hành khách */
export const hasTemplateVar = (vars: TemplateVars, key: string): boolean =>
    key in vars || key.replace(TRAVELER_SUFFIX, '') in vars;

const getTemplateVar = (vars: TemplateVars, key: string): string | number => {
    if (key in vars) return vars[key];
    const shared = key.replace(TRAVELER_SUFFIX, '');
    if (shared !== key && shared in vars) return vars[shared];
    throw new Error(missingVarMessage(key));
};

/**
 * Thay mọi "{{tên_biến}}" trong data bằng giá trị thật, trả về bản sao mới.
 * Chuỗi chỉ gồm đúng một placeholder giữ nguyên kiểu của biến (rowNumber ra số).
 * Thiếu biến thì ném lỗi, tránh gửi nhầm chuỗi "{{...}}" lên API.
 */
export function resolveTemplate<T>(value: T, vars: TemplateVars): T {
    if (typeof value === 'string') {
        const whole = /^\{\{(\w+)\}\}$/.exec(value);
        if (whole) return getTemplateVar(vars, whole[1]) as unknown as T;
        return value.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(getTemplateVar(vars, key))) as unknown as T;
    }
    if (Array.isArray(value)) {
        return value.map((item) => resolveTemplate(item, vars)) as unknown as T;
    }
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, resolveTemplate(item, vars)]),
        ) as T;
    }
    return value;
}

/* ------------------------------------------------------------------ */
/* Sinh dữ liệu theo hãng bay                                          */
/* ------------------------------------------------------------------ */

const buildScenario = (
    airlines: string[],
    combo: TravelerCombo,
    expectedStatus = combo.expectedResponse?.status ?? combo.expectedStatus ?? 200,
): BookingScenarioDraft => ({
    name: `${airlines[0]} | ${combo.name}`,
    adult: combo.adult,
    child: combo.child,
    infant: combo.infant,
    airlines,
    expectedStatus,
    ...(combo.expectedResponse && { expectedResponse: combo.expectedResponse }),
    travelers: assertTravelerOrder(combo.name, combo.travelers()),
});

/** Các hãng chạy đủ các tổ hợp hợp lệ */
const SUPPORTED_AIRLINES = ['VJ', 'VN', '9G', 'VU'];
const OW_COMBOS: TravelerCombo[] = [
    TRAVELER_COMBOS.oneAdult,
    TRAVELER_COMBOS.adultChild,
    TRAVELER_COMBOS.adultChildInfant,
    TRAVELER_COMBOS.adultTwoYoungChildrenInfant,
    TRAVELER_COMBOS.tooManyInfants,
];
/** Round trip, multi provider, multi city: 1 adt và 1 adt + 1 chd đã nằm trong các case add-on */
const RT_COMBOS: TravelerCombo[] = [
    TRAVELER_COMBOS.adultChildInfant,
    TRAVELER_COMBOS.adultTwoYoungChildrenInfant,
    TRAVELER_COMBOS.tooManyInfants,
];

/** Combo chạy trong tầng smoke (PR) của mỗi loại booking, mỗi hãng một case */
const SMOKE_COMBO: Record<BookingType, TravelerCombo> = {
    OW: TRAVELER_COMBOS.oneAdult,
    RT: TRAVELER_COMBOS.adultChildInfant,
    MP_RT: TRAVELER_COMBOS.adultChildInfant,
    MC: TRAVELER_COMBOS.adultChildInfant,
};

/** 9G multi city: 2 chặng trong 1 offer. Combo riêng, bỏ case sai nghiệp vụ tooManyInfants */
const MC_9G_COMBOS: TravelerCombo[] = [
    TRAVELER_COMBOS.adultChildInfant,
    TRAVELER_COMBOS.adultTwoYoungChildrenInfant,
];

/**
 * Id món ăn / hành lý khác nhau theo loại hành khách, nên thêm hậu tố loại vào placeholder:
 * {{mealIdF21}} → {{mealIdF21_CHILD}}, {{baggageIdD1}} → {{baggageIdD1_ADULT}}.
 * Hậu tố là giá trị của TravelerType, tra theo travelerId trong scenario.
 */
const withTravelerTypeInIds = (scenario: BookingScenarioDraft): BookingScenarioDraft => {
    if (!scenario.ancillaryOfferRequests) return scenario;
    const typeOf = new Map(scenario.travelers.map((t) => [t.id, t.travelerType]));

    return {
        ...scenario,
        ancillaryOfferRequests: scenario.ancillaryOfferRequests.map((offer) => {
            const type = typeOf.get(offer.travelerId);
            if (!type) {
                throw new Error(`Add-on for travelerId "${offer.travelerId}" but scenario "${scenario.name}" has no such traveler`);
            }
            return { ...offer, id: offer.id.replace(/\}\}$/, `_${type}}}`) };
        }),
    };
};

const withAddOns = (
    baseScenario: BookingScenarioDraft,
    title: string,
    addOns: Pick<BookingScenarioDraft, 'seatOfferRequests' | 'ancillaryOfferRequests'>,
): BookingScenarioDraft =>
    withTravelerTypeInIds({ ...baseScenario, name: `${baseScenario.airlines[0]} | ${title}`, ...addOns });

/** Hãng chiều về cho multi provider: random trong các hãng còn lại (khác hãng chiều đi) */
const returnAirlineFor = (outboundAirline: string): string =>
    pickRandom(SUPPORTED_AIRLINES.filter((airline) => airline !== outboundAirline));

/** Hãng dùng cho từng loại booking (MP_RT: chiều đi hãng a, chiều về hãng khác) */
const AIRLINES_BY_BOOKING_TYPE: Record<BookingType, (airline: string) => string[]> = {
    OW: (airline) => [airline],
    RT: (airline) => [airline, airline],
    MP_RT: (airline) => [airline, returnAirlineFor(airline)],
    MC: (airline) => [airline],
};

/** Hãng bán suất ăn (OW, RT, MP_RT). Hãng khác tạm thời đóng case meal; multi city theo MC_ADDON_PLAN */
const MEAL_AIRLINES = ['VJ'];

/** Hãng khai thác chặng ở vị trí tripIndex (MP_RT: chặng về là airlines[1]); thiếu thì lấy hãng đầu */
const airlineOfTrip = (airlines: string[], tripIndex = 1): string => airlines[tripIndex - 1] ?? airlines[0];

/** Lý do skip khi không bán suất ăn, ví dụ "VN does not sell meals" */
const noMealReason = (airlines: string[]): string => `${[...new Set(airlines)].join(', ')} does not sell meals`;

/** Có suất ăn ở chặng mà hãng chưa hỗ trợ meal thì gắn skipReason (case vẫn hiện trong report, trạng thái Skipped) */
const withMealSupport = (scenario: BookingScenarioDraft): BookingScenarioDraft => {
    const unsupported = (scenario.ancillaryOfferRequests ?? [])
        .filter((offer) => offer.category === 'MEAL')
        .map((offer) => airlineOfTrip(scenario.airlines, offer.tripIndex))
        .filter((airline) => !MEAL_AIRLINES.includes(airline));
    // Case provider (1G): lý do ghi mã provider, không ghi mã nhóm 'INTL'
    return unsupported.length
        ? { ...scenario, skipReason: noMealReason(scenario.provider ? [scenario.provider] : unsupported) }
        : scenario;
};

/** Multi city: các hãng trả cả hành trình trong 1 offer, ConfirmPrice chỉ có 1 flightOfferRequest */
const SINGLE_OFFER_MC_AIRLINES = ['9G', 'INTL'];

/** Multi city: số chặng đầu được search theo hãng. Hãng không khai báo thì lấy hết */
export const MC_LEG_COUNT_BY_AIRLINE: Record<string, number> = { '9G': 2, INTL: 2 };

const isSingleOfferMultiCity = (bookingType: BookingType | undefined, airlines: string[]): boolean =>
    bookingType === 'MC' && airlines.every((airline) => SINGLE_OFFER_MC_AIRLINES.includes(airline));

/** Scenario ghế, hành lý, suất ăn cho one way */
const buildAddOnScenarios = (airlines: string[]): BookingScenarioDraft[] => {
    const { oneAdult, adultChild, adultChildInfant, twoAdultsChildInfant } = TRAVELER_COMBOS;

    const make = (combo: TravelerCombo, title: string, addOns: Pick<BookingScenarioDraft, 'seatOfferRequests' | 'ancillaryOfferRequests'>) =>
        withAddOns(buildScenario(airlines, combo), title, addOns);
    const seats = (...picks: SeatPick[]) => ({ seatOfferRequests: buildSeatRequests(picks) });
    const ancillaries = (...offers: AncillaryOfferData[][]) => ({ ancillaryOfferRequests: offers.flat() });

    return [
        // ---------- Ghế ----------
        make(oneAdult, '1adt (seat)', seats(pick('1', DEP))),
        make(adultChild, '1adt (seat) + 1chd', seats(pick('1', DEP))),
        make(adultChild, '1adt + 1chd ( seat)', seats(pick('2', DEP))),
        make(adultChildInfant, '1adt ( seat) + 1chd + 1inf', seats(pick('1', DEP))),
        make(adultChildInfant, '1adt ( seat) + 1chd(seat) + 1inf', seats(pick('1', DEP), pick('2', DEP))),
        make(twoAdultsChildInfant, '2adt ( seat) + 1chd(seat) + 1inf', seats(pick('1', DEP), pick('2', DEP), pick('3', DEP))),

        // ---------- Hành lý ----------
        make(oneAdult, '1 adt (bag)', ancillaries(buildBagOffers('1', 'D'))),
        make(adultChild, '1 adt (bag) + 1 chd', ancillaries(buildBagOffers('1', 'D'))),
        make(adultChild, '1 adt (bag) + 1 chd (bag)',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('2', 'D'))),
        make(adultChildInfant, '1 adt + 1 chd (bag) + 1 inf', ancillaries(buildBagOffers('2', 'D'))),
        make(adultChildInfant, '1 adt (bag) + 1 chd + 1 inf', ancillaries(buildBagOffers('1', 'D'))),
        make(adultChildInfant, '1 adt (bag) + 1 chd (bag) + 1 inf',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('2', 'D'))),

        // ---------- Suất ăn: meal xN = 1 món × N phần, "2 meal x2" = 2 món × 2 phần mỗi món ----------
        make(oneAdult, '1 adt (1 meal x1)', ancillaries(buildMealOffers('1', 'D', 1, 1))),
        make(adultChild, '1 adt (1 meal x1) + 1 chd', ancillaries(buildMealOffers('1', 'D', 1, 1))),
        make(adultChild, '1 adt + 1 chd (1 meal x1)', ancillaries(buildMealOffers('2', 'D', 1, 1))),
        make(adultChild, '1 adt (1 meal x2) + 1 chd (1 meal x2)',
            ancillaries(buildMealOffers('1', 'D', 1, 2), buildMealOffers('2', 'D', 1, 2))),
        make(adultChild, '1 adt (2 meal x2) + 1 chd (2 meal x2)',
            ancillaries(buildMealOffers('1', 'D', 2, 2), buildMealOffers('2', 'D', 2, 2))),
        make(twoAdultsChildInfant, '1 adt (2 meal x2) + 1 chd (2 meal x2) + 1 adt + 1 inf',
            ancillaries(buildMealOffers('1', 'D', 2, 2), buildMealOffers('3', 'D', 2, 2))),
    ];
};

/* ------------------------------------------------------------------ */
/* Round trip / multi provider / multi city: add-on theo từng chặng     */
/* D = departure (itinerary "1"), R = return (itinerary "2")            */
/*                                                                      */
/* Tên biến placeholder có hậu tố chặng, mỗi chặng gọi offer riêng:     */
/*   ghế:      seatSessionKey{D|R}, rowNumber{D|R}{n}, columnId{D|R}{n}, segmentId{D|R}{n} */
/*   ancillary: ancillarySessionKey{D|R}{k}, mealId{D|R}{k}, baggageId{D|R}1 */
/* n = thứ tự ghế được chọn trong chặng đó, k = thứ tự món (lần gọi Ancillary Offer) */
/* ------------------------------------------------------------------ */

/** D/R cho round trip. F1/F2/F3 = chặng 1/2/3 của multi city */
export type Leg = 'D' | 'R' | 'F1' | 'F2' | 'F3';

const DEP: Leg[] = ['D'];
const RET: Leg[] = ['R'];
const BOTH: Leg[] = ['D', 'R'];
const FLIGHT1: Leg[] = ['F1'];
const FLIGHT2: Leg[] = ['F2'];
const FLIGHT3: Leg[] = ['F3'];

/** Vị trí flightOfferRequest của từng chặng trong ConfirmPrice */
export const TRIP_INDEX: Record<Leg, number> = { D: 1, R: 2, F1: 1, F2: 2, F3: 3 };

interface SeatPick {
    travelerId: string;
    legs: Leg[];
}

const pick = (travelerId: string, legs: Leg[]): SeatPick => ({ travelerId, legs });

/** Mỗi chặng đánh số ghế riêng theo thứ tự pick, ví dụ chặng đi: rowNumberD1, rowNumberD2... */
const buildSeatRequests = (picks: SeatPick[]): SeatOfferData[] => {
    const nextIndex: Partial<Record<Leg, number>> = {};
    return picks.flatMap(({ travelerId, legs }) =>
        legs.map((leg): SeatOfferData => {
            const n = (nextIndex[leg] = (nextIndex[leg] ?? 0) + 1);
            return {
                seatSessionKey: `{{seatSessionKey${leg}1}}`,
                rowNumber: `{{rowNumber${leg}${n}}}` as const,
                columnId: `{{columnId${leg}${n}}}`,
                travelerId,
                itineraryId: `{{itineraryId${leg}${n}}}`,
                segmentId: `{{segmentId${leg}${n}}}`,
                tripIndex: TRIP_INDEX[leg],
            };
        }),
    );
};

/**
 * Loại ghế bắt buộc theo vị trí ghế ở chặng `leg` (phần tử n-1 ứng với {{rowNumber<leg>n}}).
 * Hãng của chặng thuộc INFANT_SEAT_AIRLINES (VN, 9G): ghế của người lớn có em bé đi kèm
 * (infant có associatedAdultId là người đó) phải là INFANT_SEAT_TYPE (IIF). Vị trí khác undefined.
 */
export const requiredSeatTypes = (
    scenario: Pick<BookingScenarioDraft, 'airlines' | 'travelers' | 'seatOfferRequests'>,
    leg: Leg,
): (SeatType | undefined)[] => {
    if (!INFANT_SEAT_AIRLINES.includes(airlineOfTrip(scenario.airlines, TRIP_INDEX[leg]))) return [];

    const adultsWithInfant = new Set(
        scenario.travelers
            .filter((t) => t.travelerType === TravelerType.INFANT && t.associatedAdultId)
            .map((t) => t.associatedAdultId),
    );
    const ofLeg = new RegExp(`^\\{\\{rowNumber${leg}(\\d+)\\}\\}$`);
    const types: (SeatType | undefined)[] = [];
    for (const seat of scenario.seatOfferRequests ?? []) {
        const m = ofLeg.exec(String(seat.rowNumber));
        if (m) types[Number(m[1]) - 1] = adultsWithInfant.has(seat.travelerId) ? INFANT_SEAT_TYPE : undefined;
    }
    return types;
};

/**
 * itineraryId của dịch vụ ở chặng `leg`, flow gán lúc gọi Ancillary Offer:
 * offer riêng từng chặng là "1"; offer gộp nhiều chặng (9G multi city) là id itinerary của chặng trong offer,
 * ví dụ meal chuyến 2 → "2".
 */
const ancillaryItineraryIdOf = (leg: Leg): string => `{{ancillaryItineraryId${leg}}}`;

/** `dishes` món, mỗi món `portions` phần. Mỗi món nằm ở một lần gọi Ancillary Offer riêng */
const buildMealOffers = (travelerId: string, leg: Leg, dishes: number, portions: number): AncillaryOfferData[] =>
    Array.from({ length: dishes }, (_, i) => ({
        ...buildAncillaryOffer(
            `{{ancillarySessionKey${leg}${i + 1}}}`,
            travelerId,
            `{{mealId${leg}${i + 1}}}`,
            'MEAL',
            portions,
            '1',
            ancillaryItineraryIdOf(leg),
        ),
        tripIndex: TRIP_INDEX[leg],
    }));

/** Hành lý × 1, dùng chung lần gọi Ancillary Offer số 1 của chặng với món ăn số 1 */
const buildBagOffers = (travelerId: string, leg: Leg): AncillaryOfferData[] => [
    {
        ...buildAncillaryOffer(
            `{{ancillarySessionKey${leg}1}}`,
            travelerId,
            `{{baggageId${leg}1}}`,
            'BAGGAGE',
            1,
            '1',
            ancillaryItineraryIdOf(leg),
        ),
        tripIndex: TRIP_INDEX[leg],
    },
];

const buildRoundTripAddOnScenarios = (airlines: string[]): BookingScenarioDraft[] => {
    const { oneAdult, adultChild, adultChildInfant, twoAdultsChildInfant } = TRAVELER_COMBOS;

    const make = (combo: TravelerCombo, title: string, addOns: Pick<BookingScenarioDraft, 'seatOfferRequests' | 'ancillaryOfferRequests'>) =>
        withAddOns(buildScenario(airlines, combo), title, addOns);
    const seats = (...picks: SeatPick[]) => ({ seatOfferRequests: buildSeatRequests(picks) });
    const ancillaries = (...offers: AncillaryOfferData[][]) => ({ ancillaryOfferRequests: offers.flat() });

    return [
        // ---------- Ghế ----------
        make(oneAdult, '1 adt (seat - departure)', seats(pick('1', DEP))),
        make(oneAdult, '1 adt (seat - return)', seats(pick('1', RET))),
        make(oneAdult, '1 adt (seat - departure + seat - return)', seats(pick('1', BOTH))),
        make(adultChild, '1 adt (seat - departure) + 1 chd (seat - departure)',
            seats(pick('1', DEP), pick('2', DEP))),
        make(adultChild, '1 adt (seat - return) + 1 chd (seat - return)',
            seats(pick('1', RET), pick('2', RET))),
        make(adultChild, '1 adt (seat - departure) + 1 chd (seat - return)',
            seats(pick('1', DEP), pick('2', RET))),
        make(adultChild, '1 adt (seat - departure + seat - return) + 1 chd (seat - departure + seat - return)',
            seats(pick('1', BOTH), pick('2', BOTH))),
        make(adultChildInfant, '1 adt (seat - departure + seat - return) + 1 chd (seat - departure + seat - return) + 1 inf',
            seats(pick('1', BOTH), pick('2', BOTH))),
        make(twoAdultsChildInfant, '2 adt (seat - departure + seat - return) + 1 chd (seat - departure + seat - return) + 1 inf',
            seats(pick('1', BOTH), pick('2', BOTH), pick('3', BOTH))),

        // ---------- Hành lý ----------
        make(oneAdult, '1 adt (bag - departure)', ancillaries(buildBagOffers('1', 'D'))),
        make(oneAdult, '1 adt (bag - return)', ancillaries(buildBagOffers('1', 'R'))),
        make(oneAdult, '1 adt (bag - departure + bag - return)',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('1', 'R'))),
        make(adultChild, '1 adt (bag - departure) + 1 chd (bag - departure)',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('2', 'D'))),
        make(adultChild, '1 adt (bag - return) + 1 chd (bag - return)',
            ancillaries(buildBagOffers('1', 'R'), buildBagOffers('2', 'R'))),
        make(adultChild, '1 adt (bag - departure) + 1 chd (bag - departure + bag - return)',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('2', 'D'), buildBagOffers('2', 'R'))),
        make(adultChildInfant, '1 adt (bag - departure) + 1 chd (bag - departure + bag - return) + 1 inf',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('2', 'D'), buildBagOffers('2', 'R'))),
        make(twoAdultsChildInfant, '1 adt (bag - departure + bag - return) + 1 chd (bag - departure) + 1 adt + 1 inf',
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('1', 'R'), buildBagOffers('3', 'D'))),

        // ---------- Suất ăn: meal[xN] = 1 món × N phần, "2 meal[x1]" = 2 món × 1 phần ----------
        make(oneAdult, '1 adt (1 meal[x1] - departure)', ancillaries(buildMealOffers('1', 'D', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - departure)', ancillaries(buildMealOffers('1', 'D', 1, 2))),
        make(oneAdult, '1 adt (2 meal[x1] - departure)', ancillaries(buildMealOffers('1', 'D', 2, 1))),
        make(oneAdult, '1 adt (1 meal[x1] - return)', ancillaries(buildMealOffers('1', 'R', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - return)', ancillaries(buildMealOffers('1', 'R', 1, 2))),
        make(oneAdult, '1 adt (2 meal[x1] - return)', ancillaries(buildMealOffers('1', 'R', 2, 1))),
        make(oneAdult, '1 adt (1 meal[x1] - departure + 1 meal[x1] - return)',
            ancillaries(buildMealOffers('1', 'D', 1, 1), buildMealOffers('1', 'R', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - departure + 1 meal[x1] - return)',
            ancillaries(buildMealOffers('1', 'D', 1, 2), buildMealOffers('1', 'R', 1, 1))),
        make(adultChild, '1 adt (1 meal[x2] - departure) + 1 chd (1 meal[x2] - departure)',
            ancillaries(buildMealOffers('1', 'D', 1, 2), buildMealOffers('2', 'D', 1, 2))),
        make(adultChild, '1 adt (1 meal[x2] - return) + 1 chd (1 meal[x2] - return)',
            ancillaries(buildMealOffers('1', 'R', 1, 2), buildMealOffers('2', 'R', 1, 2))),
        make(adultChildInfant, '1 adt (1 meal[x2] - return) + 1 chd (1 meal[x2] - return) + 1 inf',
            ancillaries(buildMealOffers('1', 'R', 1, 2), buildMealOffers('2', 'R', 1, 2))),
    ];
};

/** Add-on mỗi hành khách mua ở multi city (3 chặng). Chặng nào không có thì bỏ trống */
interface McAddOnPlan {
    seat?: Leg;
    meal?: Leg;
    bag?: Leg;
}

const MC_ADDON_PLAN: Record<string, McAddOnPlan> = {
    VJ: { seat: 'F1', meal: 'F2', bag: 'F3' },
    // VN, VU không có meal. Giữ ghế chặng 1 + hành lý chặng 3, đổi chặng ở đây nếu cần
    VN: { seat: 'F1', bag: 'F3' },
    VU: { seat: 'F1', bag: 'F3' },
};


/**
 * Multi city (3 chặng), add-on theo MC_ADDON_PLAN của từng hãng (9G dùng hàm riêng).
 * Placeholder có hậu tố chặng: seatSessionKeyF1*, ancillarySessionKeyF2*, mealIdF21,
 * ancillarySessionKeyF3*, baggageIdF31...
 */
const buildMultiCityAddOnScenarios = (airlines: string[]): BookingScenarioDraft[] => {
    const { adultChild, adultChildInfant } = TRAVELER_COMBOS;

    const plan = MC_ADDON_PLAN[airlines[0]];
    if (!plan) throw new Error(`MC_ADDON_PLAN is not declared for airline ${airlines[0]}`);

    /** Ví dụ "(seat - 1st flight + meal - 2nd flight + bag - 3rd flight)" */
    const label = `(${[
        plan.seat && `seat - ${LEG_LABEL[plan.seat]}`,
        plan.meal && `meal - ${LEG_LABEL[plan.meal]}`,
        plan.bag && `bag - ${LEG_LABEL[plan.bag]}`,
    ].filter(Boolean).join(' + ')})`;

    /** Add-on của các hành khách được chọn (infant không mua add-on nên không truyền vào) */
    const addOns = (travelerIds: string[]): Pick<BookingScenarioDraft, 'seatOfferRequests' | 'ancillaryOfferRequests'> => ({
        seatOfferRequests: plan.seat ? buildSeatRequests(travelerIds.map((id) => pick(id, [plan.seat!]))) : undefined,
        ancillaryOfferRequests: travelerIds.flatMap((id) => [
            ...(plan.meal ? buildMealOffers(id, plan.meal, 1, 1) : []),
            ...(plan.bag ? buildBagOffers(id, plan.bag) : []),
        ]),
    });

    const make = (combo: TravelerCombo, title: string, travelerIds: string[]) =>
        withAddOns(buildScenario(airlines, combo), title, addOns(travelerIds));

    return [
        make(adultChild, `1 adt ${label} + 1 chd`, ['1']),
        make(adultChild, `1 adt ${label} + 1 chd ${label}`, ['1', '2']),
        make(adultChildInfant, `1 adt ${label} + 1 chd ${label} + 1 inf`, ['1', '2']),
    ];
};

/**
 * 9G multi city (2 chặng): mỗi hành khách chọn ghế chặng 1 + hành lý chặng 2, không có suất ăn.
 * Biến: seatSessionKeyF1*, rowNumberF1n..., ancillarySessionKeyF21, baggageIdF21
 */
const buildMultiCity9GAddOnScenarios = (airlines: string[]): BookingScenarioDraft[] => {
    const { adultChild, adultChildInfant } = TRAVELER_COMBOS;

    /** Infant không mua add-on nên không truyền vào travelerIds */
    const seatAndBag = (travelerIds: string[]) => ({
        seatOfferRequests: buildSeatRequests(travelerIds.map((id) => pick(id, FLIGHT1))),
        ancillaryOfferRequests: travelerIds.flatMap((id) => buildBagOffers(id, 'F2')),
    });

    const make = (combo: TravelerCombo, title: string, travelerIds: string[]) =>
        withAddOns(buildScenario(airlines, combo), title, seatAndBag(travelerIds));

    return [
        make(adultChild,
            '1 adt (seat - 1st flight + bag - 2nd flight) + 1 chd',
            ['1']),
        make(adultChild,
            '1 adt (seat - 1st flight + bag - 2nd flight) + 1 chd (seat - 1st flight + bag - 2nd flight)',
            ['1', '2']),
        make(adultChildInfant,
            '1 adt (seat - 1st flight + bag - 2nd flight) + 1 chd (seat - 1st flight + bag - 2nd flight) + 1 inf',
            ['1', '2']),
    ];
};

const collapseTripIndex = (scenario: BookingScenarioDraft, bookingType: BookingType): BookingScenarioDraft =>
    isSingleOfferMultiCity(bookingType, scenario.airlines)
        ? {
            ...scenario,
            seatOfferRequests: scenario.seatOfferRequests?.map((s) => ({ ...s, tripIndex: 1 })),
            ancillaryOfferRequests: scenario.ancillaryOfferRequests?.map((a) => ({ ...a, tripIndex: 1 })),
        }
        : scenario;

const withBookingTags = (scenario: BookingScenarioDraft, bookingType: BookingType, isSmoke: boolean): BookingScenarioDraft => ({
    ...collapseTripIndex(scenario, bookingType),
    bookingType,
    name: scenario.name,
    tags: [isSmoke ? '@smoke' : '@regression', `@${bookingType}`, `@${scenario.provider ?? scenario.airlines[0]}`],
});

/**
 * Case booking flow của provider GDS (1G): cùng combo và add-on với các hãng, khác tên, tag, tiêu chí chọn offer và tuyến bay.
 * Offer 1G gồm cả hành trình nên multi city dùng combo / add-on của nhóm offer gộp (2 chặng).
 */
const providerScenarios = (bookingType: AfterBookingType, source: ProviderSource): BookingScenarioDraft[] => {
    const airlines = [source.airline];
    const combos = bookingType === 'OW' ? OW_COMBOS : bookingType === 'RT' ? RT_COMBOS : MC_9G_COMBOS;
    const buildAddOns =
        bookingType === 'OW' ? buildAddOnScenarios
            : bookingType === 'RT' ? buildRoundTripAddOnScenarios
                : buildMultiCity9GAddOnScenarios;
    const ofProvider = (scenario: BookingScenarioDraft) => withProvider(scenario, source, bookingType);

    return [
        ...combos.map((combo) =>
            withBookingTags(ofProvider(buildScenario(airlines, combo)), bookingType, combo === SMOKE_COMBO[bookingType]),
        ),
        ...buildAddOns(airlines).map((scenario) =>
            withBookingTags(withMealSupport(ofProvider(scenario)), bookingType, false),
        ),
    ];
};

export const scenariosByBookingType = (bookingType: BookingType): BookingScenario[] => {
    const combos = bookingType === 'OW' ? OW_COMBOS : RT_COMBOS;

    // one way dùng add-on một chặng, các loại còn lại (2 chặng trở lên) dùng add-on theo từng chặng
    const buildAddOns =
        bookingType === 'OW' ? buildAddOnScenarios
            : bookingType === 'MC' ? buildMultiCityAddOnScenarios
                : buildRoundTripAddOnScenarios;

    const drafts = SUPPORTED_AIRLINES.flatMap((airline) => {
        const airlines = AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
        // Hãng trả cả hành trình multi city trong 1 offer (9G): combo và add-on riêng
        const singleOfferMc = isSingleOfferMultiCity(bookingType, airlines);
        const airlineCombos = singleOfferMc ? MC_9G_COMBOS : combos;
        const airlineAddOns = singleOfferMc ? buildMultiCity9GAddOnScenarios : buildAddOns;

        return [
            ...airlineCombos.map((combo) =>
                withBookingTags(buildScenario(airlines, combo), bookingType, combo === SMOKE_COMBO[bookingType]),
            ),
            // Case meal ở chặng của hãng ngoài MEAL_AIRLINES: giữ trong report nhưng skip
            ...airlineAddOns(airlines).map((scenario) => withBookingTags(withMealSupport(scenario), bookingType, false)),
        ];
    });

    // id dạng OW_01, OW_02... / RT_01... / MP_RT_01... / MC_01...
    // Provider (1G, FlyOne) xếp sau các hãng để id cũ không đổi. MP_RT không có: mỗi chặng một hãng, còn offer của provider gồm cả hành trình
    const providerDrafts = bookingType === 'MP_RT'
        ? []
        : BOOKING_PROVIDERS.flatMap((source) => providerScenarios(bookingType, source));
    return withIds<BookingScenario>(bookingType, [...drafts, ...providerDrafts]);
};

/* ------------------------------------------------------------------ */
/* Flow sau khi tạo booking: ticket (xuất vé), cancel (huỷ), exchange (đổi vé), refund (hoàn vé), void (void vé), divide (tách PNR) */
/* Các flow dùng chung một bộ luồng, khác tiền tố id và tag            */
/* ------------------------------------------------------------------ */

/** Loại booking chạy ticket / cancel / exchange / refund / void flow (không có multi provider) */
export type AfterBookingType = Extract<BookingType, 'OW' | 'RT' | 'MC'>;

/** Các luồng: booking thường, có hành lý, có suất ăn, có ghế */
type AfterBookingAddOn = 'none' | 'baggage' | 'meal' | 'seat';
const AFTER_BOOKING_ADD_ONS: AfterBookingAddOn[] = ['none', 'baggage', 'meal', 'seat'];

/** Nhãn add-on trong tên scenario (như booking flow) */
const AFTER_BOOKING_ADD_ON_LABEL: Record<Exclude<AfterBookingAddOn, 'none'>, { single: string; perLeg: string }> = {
    baggage: { single: 'bag', perLeg: 'bag' },
    meal: { single: '1 meal x1', perLeg: '1 meal[x1]' },
    seat: { single: 'seat', perLeg: 'seat' },
};

/**
 * Tên theo tổ hợp khách như booking flow, add-on gắn cho khách 1, ví dụ "1 adt", "1 adt (bag)",
 * "1 adt (bag - departure + bag - return)", "1 adt (seat - 1st flight + seat - 2nd flight)"
 */
const comboTitleOf = (combo: TravelerCombo, addOn: AfterBookingAddOn, legs: Leg[]): string => {
    if (addOn === 'none') return combo.name;
    const { single, perLeg } = AFTER_BOOKING_ADD_ON_LABEL[addOn];
    const label = legs.length === 1
        ? `(${single})`
        : `(${legs.map((leg) => `${perLeg} - ${LEG_LABEL[leg].replace(/ leg$/, '')}`).join(' + ')})`;
    // Khách 1 nằm ở đầu tên combo: "1 adt" → "1 adt (bag)"; "2 adt" → "1 adt (bag) + 1 adt" (chỉ khách 1 mua add-on)
    const [first, ...rest] = combo.name.split(' + ');
    const m = /^(\d+) (\w+)$/.exec(first);
    const head = m && Number(m[1]) > 1
        ? [`1 ${m[2]} ${label}`, `${Number(m[1]) - 1} ${m[2]}`]
        : [`${first} ${label}`];
    return [...head, ...rest].join(' + ');
};

/** Chặng có add-on: mọi chặng được search (9G multi city chỉ search 2 chặng) */
const afterBookingLegsOf = (bookingType: AfterBookingType, airline: string): Leg[] => {
    if (bookingType === 'OW') return DEP;
    if (bookingType === 'RT') return BOTH;
    return [FLIGHT1, FLIGHT2, FLIGHT3].flat().slice(0, MC_LEG_COUNT_BY_AIRLINE[airline] ?? 3);
};

/**
 * Hãng không bán suất ăn thì bỏ luồng meal.
 * Multi city theo MC_ADDON_PLAN (9G không có meal); OW, RT theo MEAL_AIRLINES
 */
const sellsMeal = (bookingType: AfterBookingType, airline: string): boolean =>
    bookingType === 'MC' ? !!MC_ADDON_PLAN[airline]?.meal : MEAL_AIRLINES.includes(airline);

/** Provider GDS bán vé của nhiều hãng: mã `airlines` gửi lên Search và tuyến dùng để lấy được offer của provider đó */
interface ProviderSource {
    provider: string;
    airline: string;
    /** Chỉ chọn offer có isNdc bằng giá trị này. Bỏ trống = không lọc */
    isNdc?: boolean;
    routes: Record<AfterBookingType, RoutePoint[]>;
}

/**
 * 1G là provider, không phải mã hãng: request Search gửi airlines ['INTL'], rồi chọn offer có provider = '1G'
 * (hãng bất kỳ). Chặng nội địa không có offer 1G nên dùng tuyến quốc tế. Offer 1G gồm cả hành trình (RT, MC 2 chặng).
 */
const PROVIDER_1G: ProviderSource = {
    provider: '1G',
    airline: 'INTL',
    routes: {
        OW: [{ originLocationCode: 'KUL', destinationLocationCode: 'SIN' }],
        RT: [
            { originLocationCode: 'KUL', destinationLocationCode: 'SIN' },
            { originLocationCode: 'SIN', destinationLocationCode: 'KUL' },
        ],
        MC: [
            { originLocationCode: 'SGN', destinationLocationCode: 'BKK' },
            { originLocationCode: 'BKK', destinationLocationCode: 'HAN' },
        ],
    },
};

/**
 * FlyOne: provider riêng, giống 1G (request Search gửi airlines ['INTL'], chọn offer có provider = 'FLYONE'),
 * cùng tuyến với 1G. Không bán suất ăn nên case meal bị skip qua withMealSupport.
 */
const PROVIDER_FLYONE: ProviderSource = {
    ...PROVIDER_1G,
    provider: 'FLYONE',
};

/** Provider của booking flow, theo thứ tự id (thêm provider mới vào cuối để id cũ không đổi) */
const BOOKING_PROVIDERS: ProviderSource[] = [PROVIDER_1G, PROVIDER_FLYONE];

/** Thứ tự hãng của booking flow, chuẩn cho mọi flow: các hãng (SUPPORTED_AIRLINES) rồi provider (BOOKING_PROVIDERS) */
const AIRLINE_ORDER: readonly string[] = [...SUPPORTED_AIRLINES, ...BOOKING_PROVIDERS.map((source) => source.provider)];

/** Vị trí hãng / provider của scenario trong AIRLINE_ORDER; không có thì xếp cuối */
const airlineRankOf = ({ provider, airlines }: BookingScenarioDraft): number => {
    const index = AIRLINE_ORDER.indexOf(provider ?? airlines[0]);
    return index < 0 ? AIRLINE_ORDER.length : index;
};

/** Scenario có mua ghế hoặc dịch vụ */
const hasAddOnRequests = ({ seatOfferRequests, ancillaryOfferRequests }: BookingScenarioDraft): boolean =>
    !!seatOfferRequests?.length || !!ancillaryOfferRequests?.length;

/**
 * Xếp scenario như booking flow: theo hãng (AIRLINE_ORDER); trong một hãng, case không add-on trước, có add-on sau,
 * cùng nhóm thì giữ thứ tự khai báo. Gọi trước withIds, nên id đánh liên tục theo hãng
 */
const byAirlineOrder = <T extends BookingScenarioDraft>(drafts: T[]): T[] =>
    drafts
        .map((draft, index) => ({ draft, index }))
        .sort((a, b) =>
            airlineRankOf(a.draft) - airlineRankOf(b.draft)
            || Number(hasAddOnRequests(a.draft)) - Number(hasAddOnRequests(b.draft))
            || a.index - b.index)
        .map(({ draft }) => draft);

/** Gắn provider vào scenario: chọn offer theo provider, tuyến riêng, tên dùng mã provider thay mã nhóm 'INTL' */
const withProvider = (
    scenario: BookingScenarioDraft,
    source: ProviderSource,
    bookingType: AfterBookingType,
): BookingScenarioDraft => ({
    ...scenario,
    name: scenario.name.replace(`${source.airline} | `, `${source.provider} | `),
    provider: source.provider,
    isNdc: source.isNdc,
    route: source.routes[bookingType],
});

/**
 * Mỗi hãng × 4 luồng (thường, hành lý, suất ăn, ghế), mặc định 1 người lớn, add-on mua cho khách 1 ở mọi chặng.
 * Tên theo tổ hợp khách như booking flow, ví dụ "VJ | 1 adt (bag)" (comboTitleOf). Id `<idPrefix>_<type>_<NN>`,
 * tag `tag` + loại + hãng (không có @smoke / @regression, để chạy booking không kéo theo flow này).
 * `providers`: thêm 4 luồng cho mỗi provider GDS; tên và tag dùng mã provider
 * thay cho mã hãng, ví dụ "1G | 1 adt", @1G.
 * `supportedAirlines`, `combo`: hãng và tổ hợp hành khách của flow, mặc định mọi hãng, 1 người lớn.
 * `addOns`: các luồng cần chạy, mặc định đủ 4 luồng. Luồng suất ăn bị bỏ khi không hãng / provider nào của flow
 * bán suất ăn ở loại booking này (hãng khác trong cùng flow vẫn giữ luồng, trạng thái Skipped).
 * `extras`: case riêng của từng flow.
 * Mọi scenario (kể cả extras) xếp theo hãng như booking flow (byAirlineOrder) rồi mới gán id.
 */
const afterBookingScenarios = (
    bookingType: AfterBookingType,
    { idPrefix, extras = [], ...options }: AfterBookingOptions & {
        idPrefix: string;
        extras?: BookingScenarioDraft[];
    },
): BookingScenario[] =>
    withIds<BookingScenario>(`${idPrefix}_${bookingType}`, byAirlineOrder([...afterBookingDrafts(bookingType, options), ...extras]));

/** Tuỳ chọn dựng các luồng sau booking (xem afterBookingScenarios) */
interface AfterBookingOptions {
    tag: string;
    supportedAirlines?: readonly string[];
    combo?: TravelerCombo;
    providers?: ProviderSource[];
    addOns?: readonly AfterBookingAddOn[];
}

/** Các luồng của afterBookingScenarios, chưa gán id: flow tự ghép với case riêng khi cần thứ tự id khác */
function afterBookingDrafts(
    bookingType: AfterBookingType,
    { tag, supportedAirlines = SUPPORTED_AIRLINES, combo = TRAVELER_COMBOS.oneAdult, providers = [], addOns = AFTER_BOOKING_ADD_ONS }: AfterBookingOptions,
): BookingScenarioDraft[] {
    const sources: { airline: string; source?: ProviderSource }[] = [
        ...supportedAirlines.map((airline) => ({ airline })),
        ...providers.map((source) => ({ airline: source.airline, source })),
    ];
    // Không hãng nào của flow bán suất ăn: bỏ hẳn luồng meal thay vì để toàn case Skipped
    const anySellsMeal = sources.some(({ airline }) => sellsMeal(bookingType, airline));
    const lanes = addOns.filter((addOn) => addOn !== 'meal' || anySellsMeal);
    return sources.flatMap(({ airline, source }) => {
        const airlines = source ? [airline] : AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
        const legs = afterBookingLegsOf(bookingType, airline);
        const base = () => buildScenario(airlines, combo);

        const addOnsOf = (addOn: AfterBookingAddOn): Pick<BookingScenarioDraft, 'seatOfferRequests' | 'ancillaryOfferRequests'> => {
            switch (addOn) {
                case 'baggage':
                    return { ancillaryOfferRequests: legs.flatMap((leg) => buildBagOffers('1', leg)) };
                case 'meal':
                    return { ancillaryOfferRequests: legs.flatMap((leg) => buildMealOffers('1', leg, 1, 1)) };
                case 'seat':
                    return { seatOfferRequests: buildSeatRequests([pick('1', legs)]) };
                default:
                    return {};
            }
        };

        return lanes.map((addOn): BookingScenarioDraft => {
            const draft = withAddOns(base(), comboTitleOf(combo, addOn, legs), addOnsOf(addOn));
            const scenario = source ? withProvider(draft, source, bookingType) : draft;
            return {
                ...collapseTripIndex(scenario, bookingType),
                bookingType,
                tags: [tag, `@${bookingType}`, `@${source?.provider ?? airline}`],
                // Hãng không bán suất ăn: giữ luồng meal trong report nhưng skip
                ...(addOn === 'meal' && !sellsMeal(bookingType, airline) && { skipReason: noMealReason([source?.provider ?? airline]) }),
            };
        });
    });
}

/** Scenario ticket flow (tạo booking → retrieve → xuất vé): id TK_OW_01..., tag @ticket */
export const ticketScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] =>
    afterBookingScenarios(bookingType, { idPrefix: 'TK', tag: '@ticket' });

/** Scenario cancel flow (tạo booking → retrieve → huỷ): id CC_OW_01..., tag @cancel */
export const cancelScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] =>
    afterBookingScenarios(bookingType, { idPrefix: 'CC', tag: '@cancel' });

/**
 * Negative: hãng chỉ đổi cả itinerary (ITINERARY_EXCHANGE_AIRLINES) nhưng request chỉ chọn 1 segment của chuyến nối.
 * Chỉ chạy OW: SGN-HAN của VJ có chuyến nối, và lỗi không phụ thuộc loại booking.
 * TODO: tài liệu chưa có mã lỗi nên chỉ kiểm status 400, bổ sung `code` khi BA xác nhận.
 */
const exchangeSingleSegmentScenarios = (): BookingScenarioDraft[] =>
    ITINERARY_EXCHANGE_AIRLINES.map((airline) => ({
        ...buildScenario([airline], TRAVELER_COMBOS.oneAdult),
        name: `${airline} | ${TRAVELER_COMBOS.oneAdult.name}, with connecting flight, exchange only 1 segment`,
        bookingType: 'OW',
        tags: ['@exchange', '@OW', `@${airline}`],
        exchangeOptions: { scope: 'segment', connectingOnly: true, expectedError: { status: 400 } },
    }));

/** Hãng có rule hạng vé (EXCHANGE_FARE_CLASSES), chạy các case nâng / hạ hạng và hạng không được đổi */
const FARE_CLASS_AIRLINES: readonly string[] = ['VN', '9G'];

/**
 * Lỗi kỳ vọng khi hạ hạng hoặc đổi vé hạng không được đổi.
 * TODO: chưa có tài liệu / response thật (specs/flows/exchange.md Đ1.Q1), chỉ kiểm status 400 như case chọn riêng segment.
 */
const FARE_CLASS_EXCHANGE_ERROR: ExpectedResponse = { status: 400 };

/** Một case exchange OW: booking thường (không add-on), chạy với từng hãng / provider trong `sources` */
interface ExchangeCase {
    title: string;
    combo: TravelerCombo;
    /** Mã hãng, hoặc provider GDS */
    sources: readonly (string | ProviderSource)[];
    options?: ExchangeOptions;
}

/** Case OW riêng của exchange (specs/flows/exchange.md mục 2.2); id theo hãng (byAirlineOrder), trong một hãng theo thứ tự mảng */
const EXCHANGE_OW_CASES: ExchangeCase[] = [
    {
        title: 'exchange all travelers',
        combo: TRAVELER_COMBOS.adultChildInfant,
        sources: [...SUPPORTED_AIRLINES, PROVIDER_1G],
    },
    {
        title: 'upgrade fare class',
        combo: TRAVELER_COMBOS.oneAdult,
        sources: FARE_CLASS_AIRLINES,
        options: { newFareClass: 'higher' },
    },
    {
        title: 'with connecting flight, exchange whole itinerary',
        combo: TRAVELER_COMBOS.oneAdult,
        sources: ITINERARY_EXCHANGE_AIRLINES,
        options: { connectingOnly: true },
    },
    {
        title: 'downgrade fare class not allowed',
        combo: TRAVELER_COMBOS.oneAdult,
        sources: FARE_CLASS_AIRLINES,
        options: { newFareClass: 'lower', expectedError: FARE_CLASS_EXCHANGE_ERROR },
    },
    {
        title: 'non-exchangeable fare class not allowed',
        combo: TRAVELER_COMBOS.oneAdult,
        sources: FARE_CLASS_AIRLINES,
        options: { blockedClassOnly: true, expectedError: FARE_CLASS_EXCHANGE_ERROR },
    },
];

/** Dựng scenario OW từ EXCHANGE_OW_CASES: mỗi case × mỗi hãng / provider của case */
const exchangeCaseScenarios = (): BookingScenarioDraft[] =>
    EXCHANGE_OW_CASES.flatMap(({ title, combo, sources, options }) =>
        sources.map((entry): BookingScenarioDraft => {
            const source = typeof entry === 'string' ? undefined : entry;
            const airline = typeof entry === 'string' ? entry : entry.airline;
            const draft = withAddOns(buildScenario([airline], combo), `${combo.name}, ${title}`, {});
            return {
                ...(source ? withProvider(draft, source, 'OW') : draft),
                bookingType: 'OW',
                tags: ['@exchange', '@OW', `@${source?.provider ?? airline}`],
                exchangeOptions: options,
            };
        }),
    );

/**
 * Scenario exchange flow (tạo booking xuất vé luôn → retrieve → đổi vé): id EX_OW_01..., tag @exchange.
 * Có thêm provider 1G. OW có thêm negative chọn riêng segment, rồi các case của EXCHANGE_OW_CASES;
 * mọi case xếp theo hãng như booking flow (byAirlineOrder).
 */
export const exchangeScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] =>
    afterBookingScenarios(bookingType, {
        idPrefix: 'EX',
        tag: '@exchange',
        providers: [PROVIDER_1G],
        extras: bookingType === 'OW' ? [...exchangeSingleSegmentScenarios(), ...exchangeCaseScenarios()] : [],
    });

/** Hãng chạy refund flow (thêm provider 1G ở refundScenariosByBookingType) */
const REFUND_AIRLINES: readonly string[] = ['VN', '9G'];

/** Provider 1G của refund flow: chỉ đặt offer NDC (isNdc = true), OW / RT bay SGN-SYD; MC giữ tuyến của PROVIDER_1G */
const REFUND_PROVIDER_1G: ProviderSource = {
    ...PROVIDER_1G,
    isNdc: true,
    routes: {
        ...PROVIDER_1G.routes,
        OW: [{ originLocationCode: 'SGN', destinationLocationCode: 'SYD' }],
        RT: [
            { originLocationCode: 'SGN', destinationLocationCode: 'SYD' },
            { originLocationCode: 'SYD', destinationLocationCode: 'SGN' },
        ],
    },
};

/** Một case hoàn vé của refund flow OW: tổ hợp hành khách + vé cần hoàn */
interface RefundSelectionCase {
    combo: TravelerCombo;
    title: string;
    selection: TicketSelection;
    /** Negative case: lỗi kỳ vọng ở Refund pricing */
    expectedPricingError?: ExpectedResponse;
}

const FULL_REFUND_CASE: RefundSelectionCase = {
    combo: TRAVELER_COMBOS.adultChildInfant, title: 'full refund', selection: { scope: 'ALL' },
};

/**
 * Hoàn một phần. Chỉ case hoàn vé người lớn cần 2 người lớn: chọn người lớn 1,
 * vì hoàn vé người lớn 2 (đi cùng em bé) sẽ để lại em bé không có người đi kèm.
 */
const PARTIAL_REFUND_CASES: RefundSelectionCase[] = [
    { combo: TRAVELER_COMBOS.twoAdultsChildInfant, title: 'partial refund (1 adt + 1 chd)', selection: { scope: 'PARTIAL', travelerIds: ['1', '3'] } },
    { combo: TRAVELER_COMBOS.adultChildInfant, title: 'partial refund (1 chd)', selection: { scope: 'PARTIAL', travelerIds: ['2'] } },
];

/**
 * Negative: provider bắt buộc hoàn tất cả vé (FULL_REFUND_PROVIDERS) nhưng request chỉ chọn vé của 1 trẻ em.
 * TODO: status 400 là giả định (chưa có tài liệu / response thật), bổ sung `code` khi có xác nhận.
 */
const PARTIAL_REFUND_NEGATIVE_CASE: RefundSelectionCase = {
    combo: TRAVELER_COMBOS.adultChildInfant,
    title: 'partial refund (1 chd) not supported',
    selection: { scope: 'PARTIAL', travelerIds: ['2'] },
    expectedPricingError: { status: 400 },
};

/** One way, booking thường: mỗi hãng / provider hoàn toàn bộ, rồi hoàn một phần (provider bắt buộc hoàn tất cả thì là negative case) */
const refundSelectionScenarios = (): BookingScenarioDraft[] => {
    const sources: { airline: string; source?: ProviderSource }[] = [
        ...REFUND_AIRLINES.map((airline) => ({ airline })),
        { airline: REFUND_PROVIDER_1G.airline, source: REFUND_PROVIDER_1G },
    ];
    return sources.flatMap(({ airline, source }) => {
        const code = source?.provider ?? airline;
        const partialCases = FULL_REFUND_PROVIDERS.includes(code) ? [PARTIAL_REFUND_NEGATIVE_CASE] : PARTIAL_REFUND_CASES;
        return [FULL_REFUND_CASE, ...partialCases].map(({ combo, title, selection, expectedPricingError }): BookingScenarioDraft => {
            const draft = withAddOns(buildScenario([airline], combo), `${combo.name}, ${title}`, {});
            return {
                ...(source ? withProvider(draft, source, 'OW') : draft),
                bookingType: 'OW',
                tags: ['@refund', '@OW', `@${code}`],
                refundSelection: selection,
                refundExpectedPricingError: expectedPricingError,
            };
        });
    });
};

/**
 * Scenario refund flow (tạo booking xuất vé luôn → retrieve → hoàn vé): id RF_OW_01..., tag @refund.
 * OW: các luồng có add-on đặt 1 người lớn (1 vé FLIGHT nên luôn hoàn hết); luồng booking thường tách thành các case
 * hoàn toàn bộ / một phần theo hành khách (refundSelectionScenarios). Xếp theo hãng như booking flow (byAirlineOrder).
 * RT, MC: 2 người lớn, flow chọn ngẫu nhiên 1 hoặc nhiều vé (1G hoàn tất cả vé); chưa quyết định case cố định.
 */
export const refundScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] =>
    afterBookingScenarios(bookingType, {
        idPrefix: 'RF',
        tag: '@refund',
        supportedAirlines: REFUND_AIRLINES,
        combo: bookingType === 'OW' ? TRAVELER_COMBOS.oneAdult : TRAVELER_COMBOS.twoAdults,
        providers: [REFUND_PROVIDER_1G],
        ...(bookingType === 'OW' && {
            addOns: AFTER_BOOKING_ADD_ONS.filter((addOn) => addOn !== 'none'),
            extras: refundSelectionScenarios(),
        }),
    });

/** Hãng chạy void flow (thêm provider 1G ở voidScenariosByBookingType) */
const VOID_AIRLINES: readonly string[] = ['VN', '9G'];

/** Void tất cả vé, không huỷ PNR */
const VOID_ALL: VoidOptions = { selection: { scope: 'ALL' }, cancelPnr: false };

/**
 * Case void booking thường (không add-on), mặc định 1 adt + 1 chd + 1 inf.
 * Void một phần cần 2 adt + 1 chd + 1 inf: chọn người lớn 1 và trẻ em (em bé đi cùng người lớn 2, không bị bỏ lại một mình).
 */
const VOID_CASES: { title: string; combo: TravelerCombo; options: VoidOptions }[] = [
    { title: 'void all tickets', combo: TRAVELER_COMBOS.adultChildInfant, options: VOID_ALL },
    {
        title: 'void part of the tickets (1 adt + 1 chd)',
        combo: TRAVELER_COMBOS.twoAdultsChildInfant,
        options: { selection: { scope: 'PARTIAL', travelerIds: ['1', '3'] }, cancelPnr: false },
    },
    { title: 'void all tickets and cancel PNR', combo: TRAVELER_COMBOS.adultChildInfant, options: { selection: { scope: 'ALL' }, cancelPnr: true } },
];

/** Case void có add-on (void tất cả vé, booking 1 adt + 1 chd + 1 inf, add-on cho khách 1 ở mọi chặng) */
const VOID_ADD_ONS: readonly AfterBookingAddOn[] = ['baggage', 'meal', 'seat'];

/** Lỗi kỳ vọng khi void một phần với hãng chỉ cho void tất cả vé (FULL_VOID_AIRLINES, specs/flows/void.md mục 4.1) */
const PARTIAL_VOID_ERROR: ExpectedResponse = { status: 406, code: 'FLIGHT_VOID_INDIVIDUAL_NOT_SUPPORTED' };

/**
 * Scenario void flow (tạo booking xuất vé luôn → retrieve → void vé): id VO_OW_01..., tag @void.
 * Mỗi hãng / provider 1G (không lọc NDC) × VOID_CASES (booking không add-on), rồi
 * mỗi hãng / provider × VOID_ADD_ONS; xếp theo hãng như booking flow (byAirlineOrder) (void tất cả vé; VN, 9G, 1G chưa bán suất ăn nên hiện chưa có case meal).
 * Hãng thuộc FULL_VOID_AIRLINES: case void một phần là negative case.
 */
export const voidScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] => {
    const sources: { airline: string; source?: ProviderSource }[] = [
        ...VOID_AIRLINES.map((airline) => ({ airline })),
        { airline: PROVIDER_1G.airline, source: PROVIDER_1G },
    ];
    const drafts = sources.flatMap(({ airline, source }) =>
        VOID_CASES.map(({ title, combo, options }): BookingScenarioDraft => {
            const airlines = source ? [airline] : AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
            const code = source?.provider ?? airline;
            const isUnsupported = options.selection.scope === 'PARTIAL' && FULL_VOID_AIRLINES.includes(code);
            const draft = withAddOns(buildScenario(airlines, combo), `${combo.name}, ${title}`, {});
            return {
                ...(source ? withProvider(draft, source, bookingType) : draft),
                bookingType,
                tags: ['@void', `@${bookingType}`, `@${code}`],
                voidOptions: options,
                voidExpectedError: isUnsupported ? PARTIAL_VOID_ERROR : undefined,
            };
        }),
    );
    const addOnDrafts = afterBookingDrafts(bookingType, {
        tag: '@void',
        supportedAirlines: VOID_AIRLINES,
        combo: TRAVELER_COMBOS.adultChildInfant,
        providers: [PROVIDER_1G],
        addOns: VOID_ADD_ONS,
    }).map((scenario): BookingScenarioDraft => ({
        ...scenario,
        name: `${scenario.name}, void all tickets`,
        voidOptions: VOID_ALL,
    }));
    return withIds<BookingScenario>(`VO_${bookingType}`, byAirlineOrder([...drafts, ...addOnDrafts]));
};

/** Hãng chạy divide flow (thêm provider 1G ở divideScenariosByBookingType) */
const DIVIDE_AIRLINES: readonly string[] = ['VJ', 'VN', '9G'];

/**
 * Case tách PNR của booking 2 adt + 1 chd + 1 inf (id: 1, 2 ADULT, 3 CHILD, 4 INFANT; em bé đi cùng người lớn 2).
 * Người lớn có em bé chỉ gửi id người lớn, em bé đi theo; tách riêng em bé là negative (specs/flows/divide.md mục 2)
 */
const DIVIDE_CASES: { title: string; options: DivideOptions }[] = [
    { title: 'divide 1 adt', options: { travelerIds: ['1'] } },
    { title: 'divide 1 adt + 1 chd', options: { travelerIds: ['1', '3'] } },
    { title: 'divide 1 adt with inf', options: { travelerIds: ['2'] } },
    { title: 'divide 1 inf only (negative)', options: { travelerIds: ['4'], expectFailure: true } },
];

/**
 * Scenario divide flow (tạo booking xuất vé luôn → retrieve → tách hành khách ra PNR mới): id DV_OW_01..., tag @divide.
 * Mỗi hãng / provider 1G (không lọc NDC) × DIVIDE_CASES, booking không add-on.
 */
export const divideScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] => {
    const combo = TRAVELER_COMBOS.twoAdultsChildInfant;
    const sources: { airline: string; source?: ProviderSource }[] = [
        ...DIVIDE_AIRLINES.map((airline) => ({ airline })),
        { airline: PROVIDER_1G.airline, source: PROVIDER_1G },
    ];
    const drafts = sources.flatMap(({ airline, source }) =>
        DIVIDE_CASES.map(({ title, options }): BookingScenarioDraft => {
            const airlines = source ? [airline] : AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
            const code = source?.provider ?? airline;
            const draft = withAddOns(buildScenario(airlines, combo), `${combo.name}, ${title}`, {});
            return {
                ...(source ? withProvider(draft, source, bookingType) : draft),
                bookingType,
                tags: ['@divide', `@${bookingType}`, `@${code}`],
                divideOptions: options,
            };
        }),
    );
    return withIds<BookingScenario>(`DV_${bookingType}`, byAirlineOrder(drafts));
};

/** Hãng chạy rebook flow (thêm provider 1G ở rebookScenariosByBookingType) */
const REBOOK_AIRLINES: readonly string[] = ['VN', '9G', 'VU'];

/** Case rebook: booking gốc giữ chỗ hoặc đã xuất vé (booking trạng thái nào cũng đặt lại được); chỉ test isOldPnr = "false" */
const REBOOK_CASES: { title: string; options: RebookOptions }[] = [
    { title: 'rebook HOLD booking to new PNR', options: { issueTicket: false, isOldPnr: 'false' } },
    { title: 'rebook TICKETED booking to new PNR', options: { issueTicket: true, isOldPnr: 'false' } },
];

/**
 * Scenario rebook flow (tạo booking → retrieve → tính giá đặt lại → đặt lại → retrieve PNR mới): id RB_OW_01..., tag @rebook.
 * Mỗi hãng / provider 1G (không lọc NDC) × REBOOK_CASES, booking 1 adt + 1 chd + 1 inf (case base của flow sau booking), không add-on.
 */
export const rebookScenariosByBookingType = (bookingType: AfterBookingType): BookingScenario[] => {
    const combo = TRAVELER_COMBOS.adultChildInfant;
    const sources: { airline: string; source?: ProviderSource }[] = [
        ...REBOOK_AIRLINES.map((airline) => ({ airline })),
        { airline: PROVIDER_1G.airline, source: PROVIDER_1G },
    ];
    const drafts = sources.flatMap(({ airline, source }) =>
        REBOOK_CASES.map(({ title, options }): BookingScenarioDraft => {
            const airlines = source ? [airline] : AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
            const code = source?.provider ?? airline;
            const draft = withAddOns(buildScenario(airlines, combo), `${combo.name}, ${title}`, {});
            return {
                ...(source ? withProvider(draft, source, bookingType) : draft),
                bookingType,
                tags: ['@rebook', `@${bookingType}`, `@${code}`],
                rebookOptions: options,
            };
        }),
    );
    return withIds<BookingScenario>(`RB_${bookingType}`, byAirlineOrder(drafts));
};
