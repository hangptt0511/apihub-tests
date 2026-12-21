import { expect, test } from '@playwright/test';
import { FlightSearchByPnrResponseSchema } from '../schemas/flight-search-by-pnr.schema';
import { bookingTag, type TripCandidate } from '../utils/flight.utils';
import { FlightSearchValidator } from './flight-search.validator';

/**
 * Response giống hệt Search nên kế thừa FlightSearchValidator
 * (validateAll, hasNoOffers, selectCandidates, validateSelectedOfferSchema, validateSelectedFareOption);
 * chỉ thêm phần kiểm offer đã chọn để đổi vé.
 */
export class FlightSearchByPnrValidator extends FlightSearchValidator {
    protected readonly name = 'FlightSearchByPnrValidator';
    protected readonly schema = FlightSearchByPnrResponseSchema;

    // =====================================================================
    // TẦNG 5: OFFER ĐÃ CHỌN
    // =====================================================================

    /**
     * Chỉ kiểm offer đã chọn, không duyệt cả danh sách. Hãng, điểm đi / đến và ngày bay đã được selectCandidates lọc
     * theo request nên không kiểm lại. Dùng expect cứng vì Exchange pricing bắt buộc cần các field này.
     */
    validateSelectedOffer(pnrNumber: string, offer: TripCandidate): void {
        this.validateSelectedOfferSchema(offer);
        const tag = `${bookingTag(pnrNumber)} Offer ${offer.flightOfferId}`;
        expect(offer.flightOfferId, `${tag}: missing flightOfferId`).toBeTruthy();
        expect(offer.sessionKey, `${tag}: missing sessionKey`).toBeTruthy();
        expect(offer.fareOptionId, `${tag}: missing fareOptionId`).toBeTruthy();
        this.validateSelectedFareOption(offer);
    }

    /**
     * Case cần chuyến mới ở hạng cụ thể (nâng / hạ hạng) mà hết ngày thử vẫn không có: thiếu dữ liệu môi trường,
     * không phải lỗi API, nên skip test (report hiện Skipped kèm lý do) thay vì fail.
     */
    skipIfNoFareClassOffer(hasOffer: boolean, reason: string): void {
        test.skip(!hasOffer, reason);
    }
}
