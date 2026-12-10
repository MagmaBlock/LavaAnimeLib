export const BANGUMI_ORIG_IMAGE_HOST = "https://lain.bgm.tv";

export const BANGUMI_IMAGE_SIZES = [
  "large",
  "common",
  "medium",
  "small",
  "grid",
] as const;

export type BangumiImageSize = (typeof BANGUMI_IMAGE_SIZES)[number];

/** Bangumi 图片路径中的尺寸段：/pic/cover/<segment>/... */
export const BANGUMI_IMAGE_SIZE_SEGMENTS: Record<BangumiImageSize, string> = {
  large: "l",
  common: "c",
  medium: "m",
  small: "s",
  grid: "g",
};

export interface BangumiImageConfig {
  enabled: boolean;
  /** 替换 https://lain.bgm.tv 的完整基础地址，可带路径前缀，末尾不带斜杠 */
  baseUrl: string;
  size: BangumiImageSize;
  /** 追加到封面图地址末尾的后缀或请求参数；空字符串表示不追加 */
  suffix: string;
}

const BANGUMI_IMAGE_URL_PATTERN = /^(?:https?:)?\/\/lain\.bgm\.tv(\/.*)?$/i;
const COVER_SIZE_PATTERN = /\/pic\/cover\/[a-z]\//i;

export function normalizeBangumiImageBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function appendSuffix(url: string, suffix: string): string {
  if (!suffix) return url;
  if (suffix.startsWith("?") && url.includes("?")) {
    return `${url}&${suffix.slice(1)}`;
  }
  return `${url}${suffix}`;
}

/**
 * 将 Bangumi 图片站地址转换为管理员配置的镜像地址。
 *
 * - 关闭时原样返回，不做任何字符串处理。
 * - 仅处理 lain.bgm.tv 上的地址；其它来源（管理员上传 / 填写的封面）保持不变。
 * - baseUrl 替换 `https://lain.bgm.tv`，保留后面的路径。
 * - 仅封面路径（/pic/cover/）会替换尺寸段。
 * - appendSuffix=true 时仅对封面路径追加后缀或请求参数。
 */
export function transformBangumiImageUrl(
  url: string | null | undefined,
  config: BangumiImageConfig,
  options: { appendSuffix?: boolean } = {}
): string | null {
  if (!url) return null;
  if (!config.enabled) return url;

  const match = url.match(BANGUMI_IMAGE_URL_PATTERN);
  if (!match) return url;

  const baseUrl = normalizeBangumiImageBaseUrl(config.baseUrl);
  if (!baseUrl) return url;

  let path = match[1] ?? "";
  const isCover = COVER_SIZE_PATTERN.test(path);

  if (isCover) {
    path = path.replace(
      COVER_SIZE_PATTERN,
      `/pic/cover/${BANGUMI_IMAGE_SIZE_SEGMENTS[config.size]}/`
    );
  }

  let result = `${baseUrl}${path}`;
  if (options.appendSuffix && isCover) {
    result = appendSuffix(result, config.suffix);
  }
  return result;
}
