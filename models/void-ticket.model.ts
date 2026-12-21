/** Request VOID, huỷ vé trong ngày xuất (VoidTicketRequest) */
export interface VoidTicketRequest {
  /** PNR của booking cần void vé (Bắt buộc) */
  pnrNumber: string;

  /** Hãng hàng không của booking (Bắt buộc) */
  airline: string;

  /** Provider của booking (Không bắt buộc) */
  provider?: string;

  /** true: void mọi vé trong PNR; false: chỉ void các vé trong listTicket. Tài liệu ghi không bắt buộc, API thực tế bắt buộc (VOID_ALL_TICKET_NOT_NULL) */
  voidAllTicket: boolean;

  /**
   * Danh sách số vé cần void. Tài liệu ghi bắt buộc, nhưng chỉ có nghĩa khi voidAllTicket = false;
   * flow luôn gửi, kể cả khi void tất cả
   */
  listTicket: string[];

  /** true: huỷ luôn PNR sau khi void vé. Tài liệu ghi không bắt buộc, API thực tế bắt buộc (CANCEL_PNR_NOT_NULL) */
  cancelPnr: boolean;
}

/** Response VOID (VoidTicketResponse) */
export interface VoidTicketResponse {
  /** PNR của booking */
  pnrNumber?: string;

  /** Danh sách số vé đã void thành công */
  voidedTickets?: string[];

  /** Trạng thái hãng / provider trả về sau khi void (SystemStatusEnum). Tài liệu chưa liệt kê giá trị nên để string */
  systemStatus?: string;
}
