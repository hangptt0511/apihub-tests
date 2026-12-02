# Playwright TypeScript Project

## Cài đặt
```bash
npm install
npx playwright install
cp .env.example .env   # rồi điền BASE_URL, tài khoản
```

## Chạy test
```bash
npm test              # chạy headless
npm run test:headed   # xem trình duyệt
npm run test:ui       # UI mode
npm run report        # mở HTML report
```

## Cấu trúc
- `pages/` – Page Object (BasePage, BaseDialog, ...)
- `validators/` – lớp assertion (BaseUiValidator → FCLBookingUiValidator)
- `fixtures/` – fixture inject page/validator vào test
- `utils/`, `data/` – hằng số, helper, test data
- `tests/e2e`, `tests/api` – spec
