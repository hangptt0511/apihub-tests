// utils/json.utils.ts

/** Đánh dấu một số phải được gửi dạng thập phân, ví dụ 4236780 -> 4236780.0 */
export class Decimal {
    constructor(public readonly value: number) { }

    /** Số nguyên thêm ".0", số lẻ giữ nguyên */
    format(): string {
        return Number.isInteger(this.value) ? `${this.value}.0` : String(this.value);
    }

    /** JSON.stringify gọi hàm này, trả về chuỗi tạm để thay lại sau */
    toJSON(): string {
        return `__DECIMAL__${this.format()}__`;
    }
}

const DECIMAL_PLACEHOLDER = /"__DECIMAL__(-?\d+(?:\.\d+)?)__"/g;

/** Như JSON.stringify, nhưng các giá trị Decimal được in thành số thật (không có dấu nháy) */
export function stringifyJson(payload: unknown): string {
    return JSON.stringify(payload).replace(DECIMAL_PLACEHOLDER, '$1');
}