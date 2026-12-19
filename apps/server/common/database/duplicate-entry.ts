const DUPLICATE_ERRNO = 1062;
const DUPLICATE_CODES = new Set(["ER_DUP_ENTRY", "ER_DUP_KEY"]);

interface ErrorLike {
  errno?: unknown;
  code?: unknown;
  message?: unknown;
  sqlMessage?: unknown;
  cause?: unknown;
}

/**
 * 沿 cause 链收集 Drizzle / mysql2 的错误对象与文本。
 * DrizzleQueryError 会把原始 mysql2 错误包在 cause 里，因此不能只看最外层。
 */
function collectErrorChain(error: unknown): {
  candidates: ErrorLike[];
  messages: string[];
} {
  const candidates: ErrorLike[] = [];
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as ErrorLike;
    candidates.push(candidate);
    if (typeof candidate.message === "string") {
      messages.push(candidate.message);
    }
    if (typeof candidate.sqlMessage === "string") {
      messages.push(candidate.sqlMessage);
    }
    current = candidate.cause;
  }

  return { candidates, messages };
}

/** 识别 MySQL / MariaDB 唯一键冲突（ER_DUP_ENTRY 1062 / ER_DUP_KEY）。 */
export function isDuplicateEntryError(error: unknown): boolean {
  const { candidates } = collectErrorChain(error);
  return candidates.some(
    (candidate) =>
      candidate.errno === DUPLICATE_ERRNO ||
      (typeof candidate.code === "string" && DUPLICATE_CODES.has(candidate.code)),
  );
}

/**
 * 解析唯一键冲突对应的索引名，去掉库名/表名前缀。
 * 例：MySQL `for key 'user.uq_user_email'` 与 MariaDB `for key 'uq_user_email'` 均返回 `uq_user_email`。
 */
export function getDuplicateEntryKey(error: unknown): string | null {
  if (!isDuplicateEntryError(error)) return null;
  const { messages } = collectErrorChain(error);
  for (const message of messages) {
    const match = message.match(/Duplicate entry[\s\S]*? for key ['`]([^'`]+)['`]/i);
    if (!match) continue;
    const key = match[1].split(".").pop()?.trim().toLowerCase();
    if (key) return key;
  }
  return null;
}
