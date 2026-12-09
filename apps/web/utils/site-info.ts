export interface SiteInfo {
  name: string;
  shortName: string;
  description: string;
}

// 数据库中没有 siteInfo 设置时使用，保持标题、描述与 PWA 构建缺省值一致。
export const DEFAULT_SITE_INFO: SiteInfo = {
  name: "熔岩番剧库 LavaAnimeLib",
  shortName: "熔岩番剧库",
  description: "熔岩番剧库 LavaAnimeLib",
};

export function normalizeSiteInfo(value: unknown): SiteInfo {
  if (!value || typeof value !== "object") return { ...DEFAULT_SITE_INFO };
  const record = value as Record<string, unknown>;
  const pick = (key: keyof SiteInfo): string => {
    const raw = record[key];
    return typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_SITE_INFO[key];
  };

  return {
    name: pick("name"),
    shortName: pick("shortName"),
    description: pick("description"),
  };
}
