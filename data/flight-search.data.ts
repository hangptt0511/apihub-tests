import * as MODELS from '../models/flight-search.model';
import { Cabin, SpecialTravelerTypeCode, TripType } from '../models/enums';

/** Trả về ngày cách hôm nay `daysFromNow` ngày, định dạng YYYY-MM-DD */
export function futureDate(daysFromNow: number): string {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/** Request cơ bản hợp lệ: 1 chiều SGN -> HAN, 1 người lớn, hãng VN */
const validPayload = (): MODELS.FlightSearchRequest => ({
    tripType: 'ONE_WAY',
    originDestinations: [
        {
            id: '1',
            originLocationCode: 'SGN',
            destinationLocationCode: 'HAN',
            departureDate: futureDate(30),
        },
    ],
    travelerCount: { adult: 1, child: 0, infant: 0 },
    airlines: ['VN'],
});

/** Tạo request từ bản cơ bản, ghi đè các field cần thay đổi */
export function buildFlightSearchRequest(
    overrides: Partial<MODELS.FlightSearchRequest> = {}
): MODELS.FlightSearchRequest {
    return { ...validPayload(), ...overrides };
}

/* ------------------------------------------------------------------ */
/* Happy path                                                          */
/* ------------------------------------------------------------------ */

export const FLIGHT_SEARCH_DATA = {
    /** Một chiều, 1 người lớn */
    oneWay: buildFlightSearchRequest(),

    /** Khứ hồi SGN <-> HAN */
    roundTrip: buildFlightSearchRequest({
        tripType: 'RETURN',
        originDestinations: [
            { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(30) },
            { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'SGN', departureDate: futureDate(35) },
        ],
    }),

    /** Nhiều chặng SGN -> HAN -> DAD, ngày theo thứ tự thời gian */
    multiCity: buildFlightSearchRequest({
        tripType: 'MULTI_CITY',
        originDestinations: [
            { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(30) },
            { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'DAD', departureDate: futureDate(33) },
            { id: '3', originLocationCode: 'DAD', destinationLocationCode: 'SGN', departureDate: futureDate(37) },
        ],
    }),

    /** Có người lớn, trẻ em và em bé */
    multiTraveler: buildFlightSearchRequest({
        travelerCount: { adult: 2, child: 1, infant: 1 },
    }),

    /** Số người lớn tối đa (biên trên 9) */
    maxAdults: buildFlightSearchRequest({
        travelerCount: { adult: 9, child: 0, infant: 0 },
    }),

    /** Nhiều hãng bay */
    multiAirlines: buildFlightSearchRequest({
        airlines: ['VN', 'VJ', 'QH'],
    }),

    /** Lọc hạng ghế BUSINESS và giới hạn số kết quả */
    businessCabin: buildFlightSearchRequest({
        searchCriteria: {
            maxFlightOffers: 10,
            flightFilters: {
                cabinRestrictions: [{ cabin: Cabin.BUSINESS }],
            },
        },
    }),

    /** Lọc theo hãng VN và hạng ECONOMY */
    filterCarrierAndCabin: buildFlightSearchRequest({
        searchCriteria: {
            maxFlightOffers: 20,
            flightFilters: {
                carrierRestrictions: { includedCarrierCodes: ['VN'] },
                cabinRestrictions: [{ cabin: Cabin.ECONOMY }],
            },
        },
    }),

    /** Chỉ bay thẳng, không có chuyến nối chuyến */
    directOnly: buildFlightSearchRequest({
        includeConnectingFlight: false,
    }),

    /** Không lấy giá NDC */
    withoutNdc: buildFlightSearchRequest({
        includeNdc: false,
    }),

    /** Có mã khuyến mãi (thay bằng mã thật của môi trường test) */
    withPromotion: buildFlightSearchRequest({
        promotions: [{ promotionCode: 'PROMO_TEST', promotionAirline: 'VN' }],
    }),

    /** Hành khách đặc biệt: sinh viên quốc tế */
    specialTraveler: buildFlightSearchRequest({
        specialTravelerType: [{ type: [SpecialTravelerTypeCode.STU] }],
    }),
};

/* ------------------------------------------------------------------ */
/* Negative cases: mỗi case chỉ sai một điểm để biết lỗi do đâu         */
/* ------------------------------------------------------------------ */

export interface NegativeCase {
    name: string;
    /** Payload cố tình sai. Dùng `unknown` vì không còn khớp kiểu request */
    payload: unknown;
    expectedResponse?: ExpectedResponse;
     /** Bug đã biết: test vẫn chạy nhưng gắn annotation, dễ theo dõi khi dev sửa */
    knownIssue?: string;
    /** Chưa có payload tái hiện được mã lỗi này: test bị bỏ qua */
    pending?: boolean;
}

export interface ExpectedResponse {
    status: number;
    code?: string;
    message?: string;
    data?: string[];
}

/** Xoá một field khỏi request hợp lệ */
function without<K extends keyof MODELS.FlightSearchRequest>(key: K): unknown {
    const copy: Partial<MODELS.FlightSearchRequest> = { ...validPayload() };
    delete copy[key];
    return copy;
}


type OD = MODELS.FlightSearchRequest['originDestinations'][number];

/** Tạo 1 originDestination từ OD hợp lệ có sẵn, chỉ đổi id và tuyến bay */
const od = (id: OD['id'], from: string, to: string): OD => ({
    ...validPayload().originDestinations[0],
    id,
    originLocationCode: from,
    destinationLocationCode: to,
});

/** Request hợp lệ nhưng đổi tripType và danh sách originDestinations */
const withTrip = (tripType: TripType, ods: OD[]) =>
    buildFlightSearchRequest({ tripType, originDestinations: ods });

/** Request hợp lệ nhưng đổi số lượng hành khách */
const withTravelers = (adult: number, child: number, infant: number) =>
    buildFlightSearchRequest({ travelerCount: { adult, child, infant } });

const INVALID_TRIP_TYPE = { status: 400, code: 'FLIGHT_SEARCH_InvalidTripType', message: 'Invalid trip type' };
const validateError = (data: string[]) => ({ status: 400, code: 'VALIDATE_ERROR', message: 'Validate error', data });

export const FLIGHT_SEARCH_NEGATIVE_CASES: NegativeCase[] = [
    // Thiếu field bắt buộc
    { name: 'Thiếu tripType', payload: without('tripType'), expectedResponse: validateError(['TRIP_TYPE_NOT_NULL']) },
    { name: 'Thiếu originDestinations', payload: without('originDestinations'), expectedResponse: validateError(['ORIGIN_DESTINATIONS_NOT_EMPTY']) },
    { name: 'Thiếu travelerCount', payload: without('travelerCount'), expectedResponse: validateError(['TRAVELER_COUNT_NOT_NULL']) },
    { name: 'Thiếu airlines', payload: without('airlines'), expectedResponse: validateError(['AIRLINES_NOT_NULL']) },

    // ---- Invalid trip type: ràng buộc giữa tripType và originDestinations ----
    // ONE_WAY: bắt buộc đúng 1 originDestinations
    { name: 'Invalid trip type - ONE_WAY có nhiều hơn 1 originDestinations', payload: withTrip('ONE_WAY', [od('1', 'SGN', 'HAN'), od('2', 'HAN', 'DAD')]), expectedResponse: INVALID_TRIP_TYPE },

    // RETURN: bắt buộc đúng 2 originDestinations, chiều về phải đảo chiều đi
    { name: 'Invalid trip type - RETURN có 1 originDestinations', payload: withTrip('RETURN', [od('1', 'SGN', 'HAN')]), expectedResponse: INVALID_TRIP_TYPE },
    { name: 'Invalid trip type - RETURN có nhiều hơn 2 originDestinations', payload: withTrip('RETURN', [od('1', 'SGN', 'HAN'), od('2', 'HAN', 'SGN'), od('3', 'SGN', 'HAN')]), expectedResponse: INVALID_TRIP_TYPE },
    { name: 'Invalid trip type - RETURN: điểm đi chiều về không khớp điểm đến chiều đi', payload: withTrip('RETURN', [od('1', 'SGN', 'HAN'), od('2', 'DAD', 'SGN')]), expectedResponse: INVALID_TRIP_TYPE },
    { name: 'Invalid trip type - RETURN: điểm đến chiều về không khớp điểm đi chiều đi', payload: withTrip('RETURN', [od('1', 'SGN', 'HAN'), od('2', 'HAN', 'DAD')]), expectedResponse: INVALID_TRIP_TYPE },

    // MULTI_CITY: tối thiểu 2 originDestinations
    { name: 'Invalid trip type - MULTI_CITY có 1 originDestinations', payload: withTrip('MULTI_CITY', [od('1', 'SGN', 'HAN')]), expectedResponse: INVALID_TRIP_TYPE },

    // Mọi tripType: id phải theo thứ tự 1, 2, 3...
    { name: 'Invalid trip type - RETURN: id originDestinations không theo thứ tự', payload: withTrip('RETURN', [od('2', 'SGN', 'HAN'), od('1', 'HAN', 'SGN')]), expectedResponse: INVALID_TRIP_TYPE },
    { name: 'Invalid trip type - MULTI_CITY: id originDestinations không theo thứ tự (1, 3, 2)', payload: withTrip('MULTI_CITY', [od('1', 'SGN', 'HAN'), od('3', 'HAN', 'DAD'), od('2', 'DAD', 'PQC')]), expectedResponse: INVALID_TRIP_TYPE },

    // ---- Số lượng hành khách (mỗi case chỉ sai đúng 1 điều kiện) ----
    // Adult: 0-9
    { name: 'Invalid adult count - adult = -1', payload: withTravelers(-1, 2, 0), expectedResponse: validateError(['ADULT_MIN_VALUE']) },

    // Child: 0-9
    { name: 'Invalid child count - child = -1', payload: withTravelers(2, -1, 0), expectedResponse: validateError(['CHILD_MIN_VALUE']) },

    // Infant: 0 <= infant <= adult
    { name: 'Invalid infant count - infant = -1', payload: withTravelers(1, 0, -1), expectedResponse: validateError(['INFANT_MIN_VALUE']) },
    { name: 'Invalid infant count - infant > adult', payload: withTravelers(1, 0, 2), expectedResponse: validateError(['INFANT_EXCEEDS_ADULT']) },

    // Tổng adult + child: 0 < tổng <= 9
    //{ name: 'Invalid traveler count - adult + child = 0', payload: withTravelers(0, 0, 0), expectedResponse: EXCEED_MAX_TRAVELER }, // TODO: spec ghi "200" ở dòng này, cần xác nhận
    { name: 'Invalid traveler count - adult + child = 10', payload: withTravelers(9, 1, 0), expectedResponse: validateError(['FLIGHT_SEARCH_ExceedMaxTravelerCount'])},

    // Giá trị không hợp lệ
    { name: 'tripType sai enum', payload: { ...validPayload(), tripType: 'ROUND' } },
    { name: 'originDestinations rỗng', payload: buildFlightSearchRequest({ originDestinations: [] }), expectedResponse: validateError(['ORIGIN_DESTINATIONS_NOT_EMPTY']) },
    { name: 'airlines rỗng', payload: buildFlightSearchRequest({ airlines: [] }) },

    // Ngày và địa điểm
    {
        name: 'ngày bay sai định dạng',
        payload: buildFlightSearchRequest({
            originDestinations: [
                { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: '25/12/2026' },
            ],
        }),
    },
    {
        name: 'ngày bay trong quá khứ',
        payload: buildFlightSearchRequest({
            originDestinations: [
                { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(-5) },
            ],
        }),
    },
    {
        name: 'mã sân bay không tồn tại',
        payload: buildFlightSearchRequest({
            originDestinations: [
                { id: '1', originLocationCode: 'XXX', destinationLocationCode: 'HAN', departureDate: futureDate(30) },
            ],
        }),
    },
    {
        name: 'điểm đi trùng điểm đến',
        payload: buildFlightSearchRequest({
            originDestinations: [
                { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'SGN', departureDate: futureDate(30) },
            ],
        }),
    },
    {
        name: 'các chặng không theo thứ tự thời gian',
        payload: buildFlightSearchRequest({
            tripType: 'MULTI_CITY',
            originDestinations: [
                { id: '1', originLocationCode: 'SGN', destinationLocationCode: 'HAN', departureDate: futureDate(40) },
                { id: '2', originLocationCode: 'HAN', destinationLocationCode: 'DAD', departureDate: futureDate(30) },
            ],
        }),
    },

    // Bộ lọc
    {
        name: 'maxFlightOffers vượt 250',
        payload: buildFlightSearchRequest({ searchCriteria: { maxFlightOffers: 251 } }),
    },
    {
        name: 'cabin sai enum',
        payload: buildFlightSearchRequest({
            searchCriteria: { flightFilters: { cabinRestrictions: [{ cabin: 'LUXURY' as Cabin }] } },
        }),
    },
];