export const ENDPOINTS = {

    AUTH: {

        LOGIN: "/api/v1/authenticate/login",
        REFRESH_TOKEN: "/api/v1/authenticate/refresh-token"
    },

    FLIGHT: {
        SEARCH: '/api/v1/flight/offers',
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
    },
    
} as const;