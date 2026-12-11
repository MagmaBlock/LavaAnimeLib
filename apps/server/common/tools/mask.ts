/** 日志里脱敏邮箱，避免明文邮箱落盘：magma@example.com → ma***@example.com */
export function maskEmail(email: string): string {
  const trimmed = (email ?? "").trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***${domain}`;
}
