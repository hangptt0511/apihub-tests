// utils/zod-helper.ts
import { z } from 'zod';

/** Lấy giá trị thực tế trong data theo đường dẫn lỗi của Zod */
const getByPath = (data: unknown, path: PropertyKey[]) =>
  path.reduce<any>((acc, key) => acc?.[key as any], data);

/** Format lỗi Zod kèm giá trị thực tế: data[4].seatClass: ..., actual "Business" */
export const formatZodIssues = (error: z.ZodError, data: unknown): string =>
  error.issues
    .map((issue) => {
      const path = issue.path
        .map((p, i) => (typeof p === 'number' ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`))
        .join('');
      const actual = JSON.stringify(getByPath(data, issue.path));
      return `${path}: ${issue.message}, actual ${actual}`;
    })
    .join('\n');

/** Validate data theo schema, fail kèm message có actual */
export const expectSchema = <T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> => {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`Schema validation failed:\n${formatZodIssues(result.error, data)}`);
  }
  return result.data;
};