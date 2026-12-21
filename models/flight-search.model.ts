import { TravelerType, TripType, SpecialTravelerTypeCode, Cabin, SeatClass, CalculationType, AncillaryInclusion, OfferFeature } from "./enums";

/**
 * Cặp điểm đi - điểm đến.
 * Danh sách phải theo thứ tự thời gian, tính theo múi giờ của từng địa điểm.
 */
export interface OriginDestination {
    /** Mã định danh duy nhất của cặp, ví dụ "1" */
    id: string;
    /** Mã IATA của thành phố/sân bay đi, ví dụ "SGN" */
    originLocationCode: string;
    /** Mã IATA của thành phố/sân bay đến, ví dụ "HAN" */
    destinationLocationCode: string;
    /** Ngày khởi hành, định dạng YYYY-MM-DD (ISO 8601) */
    departureDate: string;
}

/** Số lượng hành khách */
export interface TravelerCount {
    /** Số người lớn: 1..9 */
    adult: number;
    /** Số trẻ em (xem quy định của hãng) */
    child: number;
    /** Số em bé, mỗi em bé phải đi kèm một người lớn (xem quy định của hãng) */
    infant: number;
}

/** Mã khuyến mãi áp dụng khi tìm chuyến bay */
export interface Promotion {
    promotionCode: string;
    promotionAirline: string;
}

/** Loại hành khách đặc biệt */
export interface SpecialTravelerType {
    type: SpecialTravelerTypeCode[];
}

/** Giới hạn theo hạng ghế */
export interface CabinRestriction {
    cabin: Cabin;
}

/** Giới hạn theo hãng bay */
export interface CarrierRestrictions {
    /** Lọc theo mã IATA của hãng, ví dụ "VN" */
    includedCarrierCodes?: string[];
}

export interface FlightFilters {
    carrierRestrictions?: CarrierRestrictions;
    cabinRestrictions: CabinRestriction[];
}

export interface SearchCriteria {
    /** Số kết quả tối đa trả về. Mặc định/tối đa: 250 */
    maxFlightOffers?: number;
    flightFilters?: FlightFilters;
}

export interface FlightSearchRequest {
    tripType: TripType;
    originDestinations: OriginDestination[];
    travelerCount: TravelerCount;
    searchCriteria?: SearchCriteria;
    /** Nếu nhập mã, hệ thống chỉ áp dụng mã đã nhập; nếu không, tự áp ưu đãi tốt nhất */
    promotions?: Promotion[];
    specialTravelerType?: SpecialTravelerType[];
    /** Danh sách hãng bay cần tìm */
    airlines: string[];
    /** Có bao gồm giá NDC không. Mặc định: true */
    includeNdc?: boolean;
    /** Có bao gồm chuyến bay nối chuyến không. Mặc định: true */
    includeConnectingFlight?: boolean;
}

/** Thông tin sân bay/thành phố của điểm đi hoặc điểm đến */
export interface AirportInfo {
    /** Mã IATA của địa điểm */
    iataCode: string;
    /** Ngày giờ theo ISO 8601 */
    at: string;
    terminal?: string;
}

export interface Aircraft {
    /** Mã máy bay IATA, ví dụ "321" */
    code: string;
}

/** Điểm dừng kỹ thuật trên một chặng bay */
export interface Stop {
    iataCode: string;
    duration: string;
    arrivalAt: string;
    departureAt: string;
}

export interface OperatingInfo {
    /** Mã hãng bay khai thác thực tế */
    carrierCode: string;
}

export interface Segment {
    id: string;
    /** Id của itinerary chứa segment này */
    itineraryId: string;
    departure: AirportInfo;
    arrival: AirportInfo;
    /** Mã hãng bán vé (marketing carrier), ví dụ "VN" */
    carrierCode: string;
    /** Số hiệu chuyến bay, ví dụ "204" */
    flightNumber: string;
    aircraft: Aircraft;
    /** Số điểm dừng kỹ thuật/vận hành trên segment */
    numberOfStops: number;
    stops: Stop[];
    operating?: OperatingInfo;
    /** ISO 8601 duration, ví dụ "PT2H15M" */
    duration: string;
    /** Trạng thái hiện tại của segment */
    segmentStatus?: string;
}

export interface Itinerary {
    id: string;
    segments: Segment[];
    /** Số điểm dừng giữa các segment */
    numberOfStops: number;
    /** ISO 8601 duration, ví dụ "PT2H15M" */
    duration: string;
}

export interface Tax {
    code: string;
    amount: number;
    description?: string;
}

/** Hoa hồng của hãng bay */
export interface AirlineCommission {
    value: number;
    currency: string;
    calculationType: CalculationType;
}

export interface Price {
    currency: string;
    /** Tổng giá đã gồm thuế và phí */
    total: number;
    /** Giá gốc trước thuế và phí */
    base: number;
    /** Hoa hồng của Enviet */
    commission: number;
    /** Phí dịch vụ của Enviet */
    serviceFee: number;
    /** Số tiền giảm khi áp mã khuyến mãi */
    discount: number;
    airlineCommission?: AirlineCommission;
    taxes: Tax[];
}

export interface BaggageInfo {
    baggageCode?: string;
    /** Tổng số kiện */
    quantity?: number;
    /** Trọng lượng cho phép */
    weight?: number;
    /** Đơn vị trọng lượng: "kg" hoặc "lbs" */
    weightUnit?: string;
    details?: string;
    freeText?: string;
}

/** Dịch vụ đi kèm (suất ăn, ...) */
export interface AncillaryService {
    id: string;
    /** Danh mục dịch vụ, ví dụ "MEAL" */
    category: string;
    /** Tên dịch vụ, ví dụ "Meals" */
    name: string;
    inclusion: AncillaryInclusion;
    description?: string;
}

export interface FareDetailsBySegment {
    itineraryId: string;
    segmentId: string;
    cabin: Cabin;
    /** Mã fare basis, ví dụ "LOXVN" */
    fareBasis: string;
    /** Mã hạng đặt chỗ, ví dụ "L" */
    fareClassCode: string;
    /** Tên nhóm vé, ví dụ "Economy" */
    fareClass: string;
    privateFare?: boolean;
    /** Hành lý ký gửi được phép */
    includedCheckedBags?: BaggageInfo;
    /** Hành lý xách tay được phép */
    carryOnBags?: BaggageInfo;
    /** Dịch vụ đi kèm miễn phí */
    ancillaryServices?: AncillaryService[];
    specialTravelerType?: string;
    secondIncludedCheckedBags?: BaggageInfo;
}

export interface Fare {
    /** Id tham chiếu của hành khách */
    travelerId: string;
    travelerType: TravelerType;
    price: Price;
    fareDetailsBySegment: FareDetailsBySegment[];
    specialTravelerType?: string;
}

export interface FareOption {
    fareOptionId: string;
    /** Loại giá, ví dụ "Economy Flex" */
    fareType: string;
    currency: string;
    totalPrice: number;
    fares: Fare[];
    /** Số ghế còn bán được (tối đa 9 cho mỗi booking) */
    availability: number;
    /**
     * true: không được giữ chỗ mà chưa thanh toán,
     * khi đặt vé phải gửi "issueTicket": true trong payload booking
     */
    payNowRequired?: boolean;
}

/** Một flight offer trong danh sách kết quả tìm kiếm */
export interface FlightSearchResponse {
    sessionKey: string;
    flightOfferId: string;
    itineraries: Itinerary[];
    /** Hãng xuất vé của offer, ví dụ ["VN"] */
    validatingAirlineCodes: string[];
    fareOptions: FareOption[];
    /** Hãng có fare rule và xuất vé được áp dụng */
    selectedValidatingAirlineCode?: string;
    /** Nhà cung cấp dữ liệu chuyến bay */
    provider?: string;
    /** true: giá chỉ dành riêng cho Enviet */
    privateFare?: boolean;
    seatClass: SeatClass;
    /** Chỉ có ý nghĩa khi tripType là RETURN: true là giá tổng gồm cả vé chiều về */
    isMergeFlight?: boolean;
    /** true: offer thuộc New Distribution Capability (NDC) */
    isNdc?: boolean;
}
export interface SelectionCriteria {
    airline?: string | null;   // selectedValidatingAirlineCode, null = không lọc
    provider?: string | null;  // offer.provider, null = không lọc
    isNdc?: boolean | null;    // offer.isNdc, null = không lọc
    /** Dịch vụ thêm offer phải hỗ trợ (in trong message không có offer). Rỗng = không lọc */
    features?: readonly OfferFeature[];
    /** Hãng (selectedValidatingAirlineCode) + isNdc của offer có hỗ trợ đủ `features` không. Bỏ trống = không lọc */
    supportsFeatures?: (airline: string, isNdc: boolean) => boolean;
    /** Bỏ offer của các hãng này (selectedValidatingAirlineCode). Bỏ trống = không loại */
    excludeAirlines?: ReadonlySet<string>;
}

export interface TripSelection {
    tripIndex: number;        
    flightOfferId: string;
    sessionKey: string;
    fareOptionId: string;
    airline: string;
    provider?: string;
}