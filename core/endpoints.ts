export const ENDPOINTS = {

    AUTH: {

        LOGIN: "/api/v1/authenticate/login",
        REFRESH_TOKEN: "/api/v1/authenticate/refresh-token"
    },

    FLIGHT: {
        SEARCH: '/api/v1/flight/offers',
        SEARCH_BY_PNR: '/api/v1/flight/offers/by-pnr',
        CONFIRM_PRICE: '/api/v1/flight/confirm-price',
        ANCILLARY_OFFERS: '/api/v1/flight/ancillaries',
        SEAT_OFFERS: '/api/v1/flight/seat',
    },

    BOOKING: {
        CREATE: '/api/v1/booking/create',
        RETRIEVE: '/api/v1/booking/retrieve',
        ISSUE: '/api/v1/booking/issue',
    },

    MANAGE_BOOKING: {
        CANCEL: '/api/v1/after-ticketing/manage-booking/cancel',
        /** Tính giá đổi vé, trả pricingKey */
        PRICING_EXCHANGE: '/api/v1/after-ticketing/pricing/exchange/issue-booking',
        /** Đổi vé thật: gửi lại request tính giá với pricingKey nhận được */
        EXCHANGE: '/api/v1/after-ticketing/manage-booking/exchange/issue-booking',
        /** Tính giá hoàn vé, trả pricingKey */
        PRICING_REFUND: '/api/v1/after-ticketing/pricing/refund',
        /** Hoàn vé thật, gửi pricingKey nhận được từ PRICING_REFUND */
        REFUND: '/api/v1/after-ticketing/manage-booking/refund',
        /** Void vé thật, có thể huỷ luôn PNR */
        VOID: '/api/v1/after-ticketing/manage-booking/void',
        /** Tách hành khách ra PNR mới */
        DIVIDE: '/api/v1/after-ticketing/manage-booking/divide',
        /** Tính giá đặt lại booking, trả flightInfo + pricingKey */
        PRICING_REBOOK: '/api/v1/after-ticketing/pricing/rebook',
        /** Đặt lại booking thật, gửi pricingKey nhận được từ PRICING_REBOOK */
        REBOOK: '/api/v1/after-ticketing/manage-booking/rebook',
    },
    
    /** Nối sau KIBANA_URL (đã gồm space), không phải BASE_URL */
    KIBANA: {
        SEARCH: '/internal/search/es',
    },
} as const;