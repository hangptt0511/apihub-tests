import { Gender } from '../models/enums';

/* Tên không dấu, chỉ gồm A-Z (hãng bay thường từ chối ký tự đặc biệt/dấu) */
const LAST_NAMES = [
    'NGUYEN', 'TRAN', 'LE', 'PHAM', 'HOANG', 'HUYNH', 'PHAN', 'VU',
    'VO', 'DANG', 'BUI', 'DO', 'NGO', 'DUONG', 'LY', 'TRINH', 'TRUONG', 'DINH', 'MAI', 'LUU', 'DAO', 'HO', 'PHUNG',
    'CAO', 'QUACH', 'DINH', 'TRUONG', 'LAI', 'BACH', 'TRAC', 'HAU', 'PHAN', 'NGUYEN',
];

const FIRST_NAMES_MALE = [
    'HUNG', 'TUAN', 'NAM', 'MINH', 'LONG', 'KHOA', 'BAO', 'DUC',
    'HUY', 'PHUC', 'THANH', 'QUANG', 'DAT', 'HIEU', 'TRUNG', 'ANH', 'SON', 'CUONG', 'TAI', 'VINH', 'QUOC', 'HOANG', 'DUY',
    'TIEN', 'KIEN', 'HIEU', 'PHAT', 'LAM', 'HAO', 'THANG', 'BINH', 'CHAU', 'LINH',
];

const FIRST_NAMES_FEMALE = [
    'LAN', 'MAI', 'HOA', 'LINH', 'TRANG', 'NGOC', 'THAO', 'HUONG',
    'VY', 'CHI', 'ANH', 'NHI', 'YEN', 'QUYEN', 'PHUONG',
    'HIEN', 'THUY', 'DUNG', 'HA', 'KHANH', 'TRAM', 'DIEP', 'DAO', 'HONG', 'TAM', 'THU', 'BICH', 'TRINH',
    'MY', 'TUYET', 'LIEN', 'HANH', 'PHUC', 'NGUYET', 'XUAN',
];

/* Tên lót, có thể 1 hoặc 2 chữ (THI THANH); ghép trước tên thành firstName */
const MIDDLE_NAMES_MALE = [
    'VAN', 'DUC', 'MINH', 'QUOC', 'HUU', 'CONG', 'GIA', 'THANH', 'DINH', 'XUAN',
    'QUANG', 'TIEN', 'BAO', 'NGOC', 'TRONG', 'HOANG', 'ANH', 'TUAN',
    'VAN DUC', 'MINH QUOC', 'HUU THANH', 'GIA BAO',
];

const MIDDLE_NAMES_FEMALE = [
    'THI', 'NGOC', 'THU', 'KIM', 'THANH', 'MINH', 'BAO', 'HONG', 'PHUONG', 'MY',
    'DIEM', 'CAM', 'TUYET', 'KHANH', 'QUYNH',
    'THI THANH', 'THI THU', 'THI NGOC', 'THI KIM', 'THI BICH', 'NGOC BAO',
];

/* Random có seed: chạy lại đúng bộ data cũ bằng TEST_SEED=123456 npx playwright test */
/** Seed của worker đang chạy (không in ra log, specs/test-logging.md mục 6.4) */
const SEED = Number(process.env.TEST_SEED ?? Date.now());

const mulberry32 = (a: number) => () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = mulberry32(SEED);

const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

export const randomLastName = (): string => pick(LAST_NAMES);

/** Ghép tên lót + tên (THI THANH + HANG = "THI THANH HANG"), bỏ tên lót có chữ trùng với tên */
const withMiddleName = (gender: Gender, givenName: string): string => {
    const all = gender === Gender.MALE ? MIDDLE_NAMES_MALE : MIDDLE_NAMES_FEMALE;
    const fit = all.filter((m) => !m.split(' ').includes(givenName));
    return `${pick(fit.length > 0 ? fit : all)} ${givenName}`;
};

/** firstName gồm tên lót + tên, ví dụ "THI THANH HANG" */
export const randomFirstName = (gender: Gender): string =>
    withMiddleName(gender, pick(gender === Gender.MALE ? FIRST_NAMES_MALE : FIRST_NAMES_FEMALE));

/* ------------------------------------------------------------------ */
/* Gia đình: cùng họ, tên không trùng nhau                             */
/* ------------------------------------------------------------------ */

export interface PersonName {
    firstName: string;
    lastName: string;
}

export interface Family {
    lastName: string;
    /** Cấp một tên mới theo giới tính (firstName = tên lót + tên), tên không trùng tên đã cấp trong gia đình này */
    nameFor(gender: Gender): PersonName;
}

export const createFamily = (): Family => {
    const lastName = randomLastName();
    const used = new Set<string>();

    return {
        lastName,
        nameFor(gender) {
            const all = gender === Gender.MALE ? FIRST_NAMES_MALE : FIRST_NAMES_FEMALE;
            const free = all.filter((n) => !used.has(n));
            const givenName = pick(free.length > 0 ? free : all);
            used.add(givenName);
            return { firstName: withMiddleName(gender, givenName), lastName };
        },
    };
};
/** Chọn ngẫu nhiên một phần tử, dùng chung seed với tên hành khách (TEST_SEED) */
export const pickRandom = <T>(list: readonly T[]): T => pick(list);

/** Chọn ngẫu nhiên 1 đến tất cả phần tử, giữ thứ tự trong danh sách; danh sách rỗng thì trả rỗng */
export const pickRandomSubset = <T>(list: readonly T[]): T[] => {
    const free = list.map((_, i) => i);
    const count = list.length === 0 ? 0 : 1 + Math.floor(rand() * list.length);
    const picked = Array.from({ length: count }, () => free.splice(Math.floor(rand() * free.length), 1)[0]);
    return picked.sort((a, b) => a - b).map((i) => list[i]);
};
