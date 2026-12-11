import type { FileProbeMeta } from "@lavaanime/shared";
import type { MediaCapabilityResult } from "./media-capability";

export type ProbeUiState = "idle" | "probing" | "ready" | "failed";

export function deriveProbeUiState(
  probe: FileProbeMeta | null | undefined,
  requestPending: boolean,
): ProbeUiState {
  if (probe?.status === "ok" || probe?.status === "partial") return "ready";
  if (probe?.status === "failed" || probe?.status === "unsupported") return "failed";
  if (requestPending) return "probing";
  return "idle";
}

/**
 * 每次切换当前文件/片源都开一个新序号，异步探测回来时只有最后一个序号能落地，
 * 避免快速切集时旧文件的探测结果覆盖新文件。
 */
export function createProbeRequestGuard() {
  let current = 0;
  return {
    begin(): number {
      current += 1;
      return current;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
  };
}

export interface PlayerFatalReason {
  reason: string;
  precise: boolean;
}

const GENERIC_FATAL_REASON =
  "当前浏览器不支持此视频的编码格式（如 HEVC 10-bit / Hi10P）";

export function buildPlayerFatalReason(
  capability: MediaCapabilityResult | null | undefined,
): PlayerFatalReason {
  if (capability?.verdict === "unsupported" && capability.reason) {
    return { reason: capability.reason, precise: true };
  }
  return { reason: GENERIC_FATAL_REASON, precise: false };
}
