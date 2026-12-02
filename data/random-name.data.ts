import { Gender } from '../models/enums';

/* Tên không dấu, chỉ gồm A-Z (hãng bay thường từ chối ký tự đặc biệt/dấu) */
const LAST_NAMES = [
    'Nguyen', 'Tran', 'Le', 'Pham', 'Hoang', 'Huynh', 'Phan', 'Vu',
    'Vo', 'Dang', 'Bui', 'Do', 'Ngo', 'Duong', 'Ly', 'Trinh', 'Truong', 'Dinh', 'Mai', 'Luu', 'Dao', 'Ho', 'Phung',
    'Cao', 'Quach', 'Dinh', 'Truong', 'Lai', 'Bach', 'Trac', 'Hau', 'Phan', 'Nguyen',
];

const FIRST_NAMES_MALE = [
    'Hung', 'Tuan', 'Nam', 'Minh', 'Long', 'Khoa', 'Bao', 'Duc',
    'Huy', 'Phuc', 'Thanh', 'Quang', 'Dat', 'Hieu', 'Trung', 'Anh', 'Son', 'Cuong', 'Tai', 'Vinh', 'Quoc', 'Hoang', 'Duy',
    'Tien', 'Kien', 'Hieu', 'Phat', 'Lam', 'Hao', 'Thang', 'Binh', 'Chau', 'Linh',
];

const FIRST_NAMES_FEMALE = [
    'Lan', 'Mai', 'Hoa', 'Linh', 'Trang', 'Ngoc', 'Thao', 'Huong',
    'Vy', 'Chi', 'Anh', 'Nhi', 'Yen', 'Quyen', 'Phuong',
    'Hien', 'Thuy', 'Dung', 'Ha', 'Khanh', 'Tram', 'Diep', 'Dao', 'Hong', 'Tam', 'Thu', 'Bich', 'Trinh',
    'My', 'Tuyet', 'Lien', 'Hanh', 'Phuc', 'Nguyet', 'Xuan',
];

/* Random có seed: chạy lại đúng bộ data cũ bằng TEST_SEED=123456 npx playwright test */
const SEED = Number(process.env.TEST_SEED ?? Date.now());
console.log(`[random-name] TEST_SEED=${SEED}`);

const mulberry32 = (a: number) => () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = mulberry32(SEED);

const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

export const randomLastName = (): string => pick(LAST_NAMES);

export const randomFirstName = (gender: Gender): string =>
    pick(gender === Gender.MALE ? FIRST_NAMES_MALE : FIRST_NAMES_FEMALE);

/* ------------------------------------------------------------------ */
/* Gia đình: cùng họ, tên không trùng nhau                             */
/* ------------------------------------------------------------------ */

export interface PersonName {
    firstName: string;
    lastName: string;
}

export interface Family {
    lastName: string;
    /** Cấp một tên mới theo giới tính, không trùng tên đã cấp trong gia đình này */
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
            const firstName = pick(free.length > 0 ? free : all);
            used.add(firstName);
            return { firstName, lastName };
        },
    };
};
/** Chọn ngẫu nhiên một phần tử, dùng chung seed với tên hành khách (TEST_SEED) */
export const pickRandom = <T>(list: readonly T[]): T => pick(list);