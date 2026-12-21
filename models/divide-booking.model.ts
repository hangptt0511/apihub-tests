/** Hành khách cần tách ra booking mới (TravelerDivided) */
export interface TravelerDivided {
  /** Id của hành khách trong booking (travelers[].id của Retrieve) cần tách ra PNR mới (Bắt buộc) */
  id: string;
}

/** Request DIVIDE, tách hành khách ra PNR mới (DivideBookingRequest) */
export interface DivideBookingRequest {
  /** PNR của booking cần tách (Bắt buộc) */
  pnrNumber: string;

  /** Hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /** Danh sách hành khách tách ra PNR mới (Bắt buộc) */
  travelers: TravelerDivided[];
}

/** Response DIVIDE (DivideBookingResponse) */
export interface DivideBookingResponse {
  /** PNR mới chứa các hành khách đã tách (Bắt buộc) */
  newPnrNumber: string;

  /** Mặt vé của PNR mới */
  newTicketFace?: string;

  /** PNR cũ, còn lại các hành khách không tách */
  oldPnrNumber?: string;

  /** Mặt vé của PNR cũ */
  oldTicketFace?: string;
}
