const SEASONS = ["1月冬", "4月春", "7月夏", "10月秋"] as const;

export function getIndexSeason(month: number): string {
  const normalized = Math.min(Math.max(Math.floor(month), 1), 12);
  return SEASONS[Math.floor((normalized - 1) / 3)];
}

/**
 * 索引页首屏默认筛选：跟随当前年份与所在档期，避免跨年后默认停在没有数据的年份。
 * 日期可注入，方便测试与固定行为。
 */
export function getDefaultIndexTab(date: Date = new Date()): {
  year: string;
  type: string;
} {
  return {
    year: `${date.getFullYear()}年`,
    type: getIndexSeason(date.getMonth() + 1),
  };
}
