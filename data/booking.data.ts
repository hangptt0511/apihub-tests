// data/traveler-scenarios.data.ts
import { AncillaryCategory, Gender, NameTitle, TravelerType } from '../models/enums';
import { futureDate } from './flight-search.data';
import { createFamily, pickRandom, type Family } from './random-name.data';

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

export interface BookingScenario {
    /** Duy nhất trong toàn mảng, dùng làm tên test */
    name: string;
    adult: number;
    child: number;
    infant: number;
    /** Mã hãng bay dùng cho request Search */
    airlines: string[];
    expectedStatus: number;
    travelers: TravelerData[];
    /** Ghế muốn chọn, nằm trong flightOfferRequests của ConfirmPrice */
    seatOfferRequests?: SeatOfferData[];
    /** Dịch vụ phụ trợ (hành lý, suất ăn...) muốn mua */
    ancillaryOfferRequests?: AncillaryOfferData[];
    bookingType?: BookingType;
    /** Ví dụ ['@smoke', '@RT', '@VJ'], dùng cho --grep và option tag của test */
    tags?: string[];
}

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

/** Người lớn thứ hai (id "3") trong nhóm có 2 người lớn */
const makeSecondAdult = (family: Family): TravelerData => ({
    id: '3',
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
/* ------------------------------------------------------------------ */

interface TravelerCombo {
    name: string;
    adult: number;
    child: number;
    infant: number;
    travelers: () => TravelerData[];
      /** Mặc định 200, case sai nghiệp vụ khai báo mã lỗi kỳ vọng */
    expectedStatus?: number;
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
                makeChild('2', family, birthDateAtDeparture(8)),
                makeSecondAdult(family),
                // em bé đi cùng người lớn thứ hai (id "3")
                makeInfant('4', family, Gender.MALE, birthDateAtDeparture(0, 8), '3'),
            ];
        },
    },
    /** Sai nghiệp vụ: infant nhiều hơn adult, kỳ vọng 400 */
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
        expectedStatus: 400,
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

const getTemplateVar = (vars: TemplateVars, key: string): string | number => {
    if (!(key in vars)) {
        throw new Error(`Thiếu biến "{{${key}}}": hãy lấy giá trị từ response API trước rồi truyền vào vars`);
    }
    return vars[key];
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

const buildScenario = (airlines: string[], combo: TravelerCombo, expectedStatus = combo.expectedStatus ?? 200,): BookingScenario => ({
    name: `${airlines[0]} | ${combo.name}`,
    adult: combo.adult,
    child: combo.child,
    infant: combo.infant,
    airlines,
    expectedStatus,
    travelers: combo.travelers(),
});

/** Các hãng chạy đủ các tổ hợp hợp lệ */
//const SUPPORTED_AIRLINES = ['VJ', 'VN', '9G', 'VU'];
const SUPPORTED_AIRLINES = ['VJ'];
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

const withAddOns = (
    baseScenario: BookingScenario,
    title: string,
    addOns: Pick<BookingScenario, 'seatOfferRequests' | 'ancillaryOfferRequests'>,
): BookingScenario => ({ ...baseScenario, name: `${baseScenario.airlines[0]} | ${title}`, ...addOns });

/** Hãng chiều về cho multi provider: random trong các hãng còn lại (khác hãng chiều đi) */
const returnAirlineFor = (outboundAirline: string): string =>
    pickRandom(SUPPORTED_AIRLINES.filter((airline) => airline !== outboundAirline));

/** Hãng dùng cho từng loại booking (MP_RT: chiều đi hãng a, chiều về hãng khác) */
const AIRLINES_BY_BOOKING_TYPE: Record<BookingType, (airline: string) => string[]> = {
    OW: (airline) => [airline],
    RT: (airline) => [airline, airline],
    MP_RT: (airline) => [airline, returnAirlineFor(airline)],
    MC: (airline) => [airline, airline], // chỉnh theo cách API nhận multi city
};

/** Scenario ghế, hành lý, suất ăn cho one way */
const buildAddOnScenarios = (airlines: string[]): BookingScenario[] => {
    const { oneAdult, adultChild, adultChildInfant, twoAdultsChildInfant } = TRAVELER_COMBOS;

    const make = (combo: TravelerCombo, title: string, addOns: Pick<BookingScenario, 'seatOfferRequests' | 'ancillaryOfferRequests'>) =>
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
        make(twoAdultsChildInfant, '2adt ( seat) + 1chd(seat) + 1inf', seats(pick('1', DEP), pick('1', DEP), pick('3', DEP))),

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
            ancillaries(buildMealOffers('1', 'D', 2, 2), buildMealOffers('2', 'D', 2, 2))),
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

export type Leg = 'D' | 'R';

const DEP: Leg[] = ['D'];
const RET: Leg[] = ['R'];
const BOTH: Leg[] = ['D', 'R'];

/** Vị trí flightOfferRequest của từng chặng trong ConfirmPrice */
const TRIP_INDEX: Record<Leg, number> = { D: 1, R: 2 };

interface SeatPick {
    travelerId: string;
    legs: Leg[];
}

const pick = (travelerId: string, legs: Leg[]): SeatPick => ({ travelerId, legs });

/** Mỗi chặng đánh số ghế riêng theo thứ tự pick, ví dụ chặng đi: rowNumberD1, rowNumberD2... */
const buildSeatRequests = (picks: SeatPick[]): SeatOfferData[] => {
    const nextIndex: Record<Leg, number> = { D: 0, R: 0 };
    return picks.flatMap(({ travelerId, legs }) =>
        legs.map((leg): SeatOfferData => {
            const n = ++nextIndex[leg];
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

/** `dishes` món, mỗi món `portions` phần. Mỗi món nằm ở một lần gọi Ancillary Offer riêng */
const buildMealOffers = (travelerId: string, leg: Leg, dishes: number, portions: number): AncillaryOfferData[] =>
    Array.from({ length: dishes }, (_, i) => ({
        ...buildAncillaryOffer(
            `{{ancillarySessionKey${leg}${i + 1}}}`,
            travelerId,
            `{{mealId${leg}${i + 1}}}`,
            'MEAL',
            portions,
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
        ),
        tripIndex: TRIP_INDEX[leg],
    },
];

const buildRoundTripAddOnScenarios = (airlines: string[]): BookingScenario[] => {
    const { oneAdult, adultChild, adultChildInfant, twoAdultsChildInfant } = TRAVELER_COMBOS;

    const make = (combo: TravelerCombo, title: string, addOns: Pick<BookingScenario, 'seatOfferRequests' | 'ancillaryOfferRequests'>) =>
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
            ancillaries(buildBagOffers('1', 'D'), buildBagOffers('1', 'R'), buildBagOffers('2', 'D'))),

        // ---------- Suất ăn: meal[xN] = 1 món × N phần, "2 meal[x1]" = 2 món × 1 phần ----------
        make(oneAdult, '1 adt (1 meal[x1] - departure)', ancillaries(buildMealOffers('1', 'D', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - departure)', ancillaries(buildMealOffers('1', 'D', 1, 2))),
        make(oneAdult, '1 adt (2 meal[x1] - departure)', ancillaries(buildMealOffers('1', 'D', 2, 1))),
        make(oneAdult, '1 adt (1 meal[x1] - return)', ancillaries(buildMealOffers('1', 'R', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - return)', ancillaries(buildMealOffers('1', 'R', 1, 2))),
        make(oneAdult, '1 adt (2 meal[x1] - return)', ancillaries(buildMealOffers('1', 'R', 2, 1))),
        make(oneAdult, '1 adt (1 meal[x1] - departure, 1 meal[x1] - return)',
            ancillaries(buildMealOffers('1', 'D', 1, 1), buildMealOffers('1', 'R', 1, 1))),
        make(oneAdult, '1 adt (1 meal[x2] - departure, 1 meal[x1] - return)',
            ancillaries(buildMealOffers('1', 'D', 1, 2), buildMealOffers('1', 'R', 1, 1))),
        make(adultChild, '1 adt (1 meal[x2] - departure) + 1 chd (1 meal[x2] - departure)',
            ancillaries(buildMealOffers('1', 'D', 1, 2), buildMealOffers('2', 'D', 1, 2))),
        make(adultChild, '1 adt (1 meal[x2] - return) + 1 chd (1 meal[x2] - return)',
            ancillaries(buildMealOffers('1', 'R', 1, 2), buildMealOffers('2', 'R', 1, 2))),
        make(adultChildInfant, '1 adt (1 meal[x2] - return) + 1 chd (1 meal[x2] - return) + 1 inf',
            ancillaries(buildMealOffers('1', 'R', 1, 2), buildMealOffers('2', 'R', 1, 2))),
    ];
};

const withBookingTags = (scenario: BookingScenario, bookingType: BookingType, isSmoke: boolean): BookingScenario => ({
    ...scenario,
    bookingType,
    name: scenario.name,
    tags: [isSmoke ? '@smoke' : '@regression', `@${bookingType}`, `@${scenario.airlines[0]}`],
});

export const scenariosByBookingType = (bookingType: BookingType): BookingScenario[] => {
    const combos = bookingType === 'OW' ? OW_COMBOS : RT_COMBOS;

    // one way dùng add-on một chặng, các loại còn lại (2 chặng trở lên) dùng add-on theo từng chặng
    const buildAddOns = bookingType === 'OW' ? buildAddOnScenarios : buildRoundTripAddOnScenarios;

    return [
        ...SUPPORTED_AIRLINES.flatMap((airline) => {
            const airlines = AIRLINES_BY_BOOKING_TYPE[bookingType](airline);
            return [
                ...combos.map((combo) =>
                    withBookingTags(buildScenario(airlines, combo), bookingType, combo === SMOKE_COMBO[bookingType]),
                ),
                ...buildAddOns(airlines).map((scenario) => withBookingTags(scenario, bookingType, false)),
            ];
        }),
    ];
};