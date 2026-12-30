/**
 * 弹幕上游渠道（danmu_api / 弹弹play 返回的 source 标识）的中文展示名与匹配优先级。
 * 全站面向用户的渠道名称统一从这里读取，避免把 migu / 360 等内部代码直接展示给用户。
 */

export const DANMAKU_SOURCE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  bilibili: "哔哩哔哩",
  bilibili1: "哔哩哔哩",
  bahamut: "巴哈姆特",
  gamer: "巴哈姆特",
  dandan: "弹弹play",
  dandanplay: "弹弹play",
  tencent: "腾讯视频",
  qq: "腾讯视频",
  iqiyi: "爱奇艺",
  qiyi: "爱奇艺",
  youku: "优酷",
  mgtv: "芒果TV",
  mango: "芒果TV",
  imgo: "芒果TV",
  migu: "咪咕视频",
  "360": "360影视",
  acfun: "AcFun",
  renren: "人人视频",
  hanju: "韩剧TV",
  hanjutv: "韩剧TV",
  sohu: "搜狐视频",
  letv: "乐视视频",
  leshi: "乐视视频",
  pptv: "PPTV",
  xigua: "西瓜视频",
  maiduidui: "埋堆堆",
  aiyifan: "爱壹帆",
  hongguo: "红果短剧",
  dongmanguo: "动漫共和国",
  jcy: "囧次元",
  animeko: "Animeko",
  lanerc: "Lanerc",
  "5dm": "5dm",
  local: "本地弹幕",
  custom: "自定义源",
  vod: "VOD 服务器",
  tmdb: "TMDB",
  douban: "豆瓣",
});

/**
 * 动漫原生 / 动漫用户常用的弹幕平台（第一梯队）。
 * 其中 bilibili / bahamut / dandan 是动漫番剧弹幕覆盖最好、体验最主流的平台。
 */
const ANIME_FIRST_TIER_SOURCES = new Set([
  "bilibili",
  "bilibili1",
  "bahamut",
  "gamer",
  "dandan",
  "dandanplay",
]);

/** 主流综合视频平台（第二梯队）。 */
const MAINSTREAM_VIDEO_SOURCES = new Set([
  "iqiyi",
  "qiyi",
  "tencent",
  "qq",
  "youku",
  "mgtv",
  "mango",
  "imgo",
  "acfun",
]);

function normalizeDanmakuSource(source?: string | null): string {
  return typeof source === "string" ? source.trim().toLowerCase() : "";
}

/**
 * 渠道中文名：
 * - 空值 / 无渠道名返回空字符串（调用方直接省略渠道段）；
 * - 已知渠道返回标准中文名，避免出现 `【migu】`、`from 360` 等代码串；
 * - 未知渠道兜底「其他平台」。
 */
export function getDanmakuSourceLabel(source?: string | null): string {
  const key = normalizeDanmakuSource(source);
  if (!key) return "";
  return DANMAKU_SOURCE_LABELS[key] ?? "其他平台";
}

/** 是否为动漫常用 / 原生弹幕平台（用于自动匹配优先与回退判断）。 */
export function isPreferredDanmakuSource(source?: string | null): boolean {
  const key = normalizeDanmakuSource(source);
  // 没有渠道后缀（官方弹弹play 或旧版上游）不做降级，直接信任匹配结果
  if (!key) return true;
  return ANIME_FIRST_TIER_SOURCES.has(key);
}

/**
 * 候选打分中的渠道加权（仅用于同标题/年份置信下的破平排序，幅度远小于标题/年份主分，
 * 不会把低置信候选抬过匹配阈值）：
 * bilibili(12) > bahamut/gamer(10) > dandan/dandanplay(9)
 * > iqiyi(6) > tencent/qq(5) > youku(4) > mgtv(3) > acfun(2)
 * > migu(0) > 360(-2)
 * 未提供渠道或未知渠道不加不减，保持既有标题/年份/集数打分手感。
 */
export function getDanmakuSourceBonus(source?: string | null): number {
  const key = normalizeDanmakuSource(source);
  if (!key) return 0;
  switch (key) {
    case "bilibili":
    case "bilibili1":
      return 12;
    case "bahamut":
    case "gamer":
      return 10;
    case "dandan":
    case "dandanplay":
      return 9;
    case "iqiyi":
    case "qiyi":
      return 6;
    case "tencent":
    case "qq":
      return 5;
    case "youku":
      return 4;
    case "mgtv":
    case "mango":
    case "imgo":
      return 3;
    case "acfun":
      return 2;
    case "migu":
      return 0;
    case "360":
      return -2;
    default:
      return MAINSTREAM_VIDEO_SOURCES.has(key) ? 1 : 0;
  }
}
