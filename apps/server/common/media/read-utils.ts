import type { ProbeRangeSource } from "./range-source.js";

export async function readBytes(
  source: ProbeRangeSource,
  offset: number,
  length: number,
): Promise<Buffer> {
  const start = Math.max(0, Math.floor(offset));
  const end = Math.min(source.size, start + Math.max(0, Math.floor(length)));
  if (end <= start) return Buffer.alloc(0);
  const value = await source.read(start, end);
  return Buffer.isBuffer(value)
    ? value
    : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
}
