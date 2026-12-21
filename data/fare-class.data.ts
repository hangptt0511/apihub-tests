// data/fare-class.data.ts

/** Hạng đặt chỗ của một hãng trong rule đổi vé */
export interface FareClassRule {
    /** Thứ bậc hạng, số lớn là hạng cao hơn. Đổi vé: level cũ <= level mới */
    level: number;
    /** false: vé đang ở hạng này không được đổi */
    upgradeAllowed: boolean;
}

/** Dựng bảng từ danh sách hạng theo thứ tự level tăng dần (từ 1); `notAllowed`: các hạng có upgrade_allowed = 0 */
const fareClassTable = (classes: string, notAllowed: string): Readonly<Record<string, FareClassRule>> =>
    Object.fromEntries(
        [...classes].map((code, i) => [code, { level: i + 1, upgradeAllowed: !notAllowed.includes(code) }]),
    );

/**
 * Rule đổi vé theo hạng đặt chỗ (fareClassCode) của từng hãng. Hãng không có trong bảng thì không giới hạn hạng.
 * Hãng có trong bảng mà hạng không có trong danh sách thì coi như không đổi được.
 */
export const EXCHANGE_FARE_CLASSES: Readonly<Record<string, Readonly<Record<string, FareClassRule>>>> = {
    VN: fareClassTable('GAPETRNQLKHSMBYUZWIDCJ', 'GAP'),
    '9G': fareClassTable('VUROTQNMLKHBWYEZICJ', 'VU'),
};
