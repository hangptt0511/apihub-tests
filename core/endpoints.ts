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
    },

    PRICE_TOLL_BUYING: {
        LIST: "/service/Pricing/api/v1/en-US/PriceTollBuying",
        CREATE: "/service/Pricing/api/v1/en-US/PriceTollBuying",
        DELETE: (id: number | string) => `/service/Pricing/api/v1/en-US/PriceTollBuying/${id}`
    },

    FCL_BOOKING: {
        LIST: "/service/Booking/api/v1/en-US/csFCLBooking",
        DELETE: (id: number | string) => `/service/Booking/api/v1/en-US/csFCLBooking/${id}`,
    },

    FCL_QUOTATION: {
        LIST: "/service/Pricing/api/v1/en-US/saleFCLQuotationRoute/GetAll",
        CREATE: "/service/Quotation/api/v1/en-US/FCLQuotation/Save",
        REVOKE: "/service/Pricing/api/v1/en-US/saleFCLQuotationRoute/Reversed",
    },

    PRICE_FCL_RATE_CARD: {
        LIST: "/service/Pricing/api/v1/en-US/priceFCLRateCardList/GetAll",
        APPROVE: "/service/Pricing/api/v1/en-US/PriceFCLRateCardList/Approval",
    },

    REFERENCE_DATA: {
        WEIGHTRANGE: "/service/Catalogue/api/v1/en-US/catweigthrange/GetAll",
        CUSTOMER: "/service/Catalogue/api/v1/en-US/CatPartner/Customer",
        CONTAINER_TYPE_ALL: "/service/Catalogue/api/v1/en-US/CatContainerType/GetAll",
        CONTAINER_TYPE: "/service/Catalogue/api/v1/en-US/CatContainerType",
    }

} as const;