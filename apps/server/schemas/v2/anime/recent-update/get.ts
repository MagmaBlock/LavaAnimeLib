import { z } from "zod";

/**
 * 查询参数是字符串：axios 会把 false 序列化成 "false"。
 * 不能直接用 z.coerce.boolean()，因为 Boolean("false") === true。
 */
const booleanQuery = z.preprocess((value) => {
  if (value === undefined) return true;
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return value;
}, z.boolean());

export const getRecentUpdatesQuerySchema = z.object({
  skip: z.coerce.number().int().min(0).default(0),
  take: z.coerce.number().int().min(0).default(20),
  ignoreDuplicate: booleanQuery.default(true),
});
