import type { DdpComment } from "../api-clients/dandanplay.js";

/** 与 artplayer-plugin-danmuku 一致的模式：0 滚动 / 1 顶部 / 2 底部 */
export type DanmakuMode = 0 | 1 | 2;

export interface DanmakuCommentItem {
  /** 相对视频开头的出现时间（秒） */
  time: number;
  mode: DanmakuMode;
  /** #rrggbb */
  color: string;
  text: string;
}

/**
 * 从弹弹play 的 bangumiUrl / onlineDatabases 中解析 Bangumi.tv 条目 ID。
 * 弹弹play 自身的 bangumiId 是内部 ID，不能与 bgm.tv subject ID 混用。
 */
export function parseBangumiSubjectId(
  url: string | null | undefined
): number | null {
  if (!url) return null;
  const match = /(?:bangumi|bgm)\.tv\/subject\/(\d+)/i.exec(url);
  if (!match) return null;
  const id = parseInt(match[1], 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/** 弹弹play 颜色为十进制整数（BGR 顺序与 RGB 一致，直接按 0xRRGGBB 解析） */
export function parseDdpColor(raw: number): string {
  if (!Number.isFinite(raw) || raw < 0 || raw > 0xffffff) return "#ffffff";
  return `#${raw.toString(16).padStart(6, "0")}`;
}

/** 弹弹play 模式：1/2/3 滚动，6 逆向滚动，5 顶部，4 底部 */
export function convertDdpMode(mode: number): DanmakuMode {
  if (mode === 5) return 1;
  if (mode === 4) return 2;
  return 0;
}

/** 解析 "时间,模式,颜色,用户ID"，非法条目返回 null */
export function parseDdpComment(
  comment: DdpComment
): DanmakuCommentItem | null {
  const text = comment?.m;
  if (typeof text !== "string" || text.trim() === "") return null;

  const parts = String(comment.p ?? "").split(",");
  if (parts.length < 3 || parts[0].trim() === "") return null;
  const time = Number(parts[0]);
  if (!Number.isFinite(time) || time < 0) return null;

  return {
    time,
    mode: convertDdpMode(Number(parts[1])),
    color: parseDdpColor(Number(parts[2])),
    text,
  };
}

/** 转换为前端渲染格式并按时间升序（上游不保证顺序） */
export function convertDdpComments(
  comments: DdpComment[] | null | undefined
): DanmakuCommentItem[] {
  if (!Array.isArray(comments)) return [];
  const result: DanmakuCommentItem[] = [];
  for (const comment of comments) {
    const item = parseDdpComment(comment);
    if (item) result.push(item);
  }
  return result.sort((a, b) => a.time - b.time);
}
