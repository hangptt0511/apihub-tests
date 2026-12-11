import type { FlightOfferIdentification } from './seat-offer.model';
import type { Price } from './confirm-price.model';
import { AncillaryCategory, TravelerType } from './enums';

// ==========================================
// REQUEST MODELS
// ==========================================

/**
 * Request lấy danh sách dịch vụ bổ trợ (Ancillary Offer)
 */
export interface AncillaryOfferRequest {
  /**
   * Mã đặt chỗ (PNR).
   * Loại trừ lẫn nhau với `flightOfferIdentification` (chỉ truyền 1 trong 2: có `pnrNumber` thì không truyền `flightOfferIdentification` và ngược lại).
   */
  pnrNumber?: string;

  /**
   * Thông tin định danh flight offer được chọn.
   * Loại trừ lẫn nhau với `pnrNumber` (bắt buộc khi không có `pnrNumber`).
   */
  flightOfferIdentification?: FlightOfferIdentification;

  /** Mã hãng hàng không (Bắt buộc) */
  airline: string;
}

// ==========================================
// RESPONSE & SUB-MODELS
// ==========================================

/** Điều kiện mua dịch vụ bổ trợ */
export interface PurchaseCondition {
  /** Cho phép mua nhiều item cùng loại hay không */
  allowMultipleItems?: boolean;

  /** Số lượng tối đa có thể mua cho mỗi hành khách */
  maximumPerPassengerCount?: number;
}

/** Thông tin chi tiết của một gói dịch vụ bổ trợ (Ancillary Offer) */
export interface AncillaryOffer {
  /** ID của ancillary offer trong danh sách (Ví dụ: "1") */
  id?: string;

  /** Mã định danh hành trình (itinerary) */
  itineraryId?: string;

  /** Mã định danh chặng bay (segment) */
  segmentId?: string;

  /** Nhóm dịch vụ bổ trợ (Ví dụ: MEAL, BAGGAGE, SEAT...) */
  category?: AncillaryCategory;

  /** Tên dịch vụ bổ trợ */
  name?: string;

  /** Mô tả dịch vụ bổ trợ */
  description?: string;

  /** Loại hành khách: ADULT, CHILD, INFANT */
  travelerType?: TravelerType;

  /** Thông tin chi tiết giá */
  price?: Price;

  /** Mã sân bay khởi hành theo chuẩn IATA (Ví dụ: "SGN") */
  departure?: string;

  /** Mã sân bay đến theo chuẩn IATA (Ví dụ: "HAN") */
  arrival?: string;

  /** Đơn vị đo lường (Ví dụ: "kg") */
  unitOfMeasure?: string;

  /** Khối lượng áp dụng (tùy thuộc vào dịch vụ như hành lý) */
  weight?: string | number;

  /** Số kiện bao gồm trong dịch vụ (Ví dụ: 1) */
  piece?: string;

  /** Thông tin mô tả tự do bổ sung về dịch vụ */
  freeText?: string;

  /** Cho biết có bắt buộc nhập/chọn số lượng khi mua dịch vụ hay không */
  quantityRequired?: boolean;

  /** Điều kiện mua dịch vụ bổ trợ */
  purchaseCondition?: PurchaseCondition;
}

/** Response trả về của API Ancillary Offer */
export interface AncillaryOfferResponse {
  /** Mã session key dùng để theo dõi danh sách ancillary */
  ancillarySessionKey?: string;

  /** Danh sách các gói dịch vụ bổ trợ khả dụng */
  ancillaryOffers?: AncillaryOffer[];
}

export interface AncillarySelection {
     id: string;
    category: string;      // BAGGAGE, MEAL...
    itineraryId: string;   // bắt buộc vì AncillaryOfferRequest của confirm price cần
    segmentId?: string;
    travelerType?: TravelerType;
}