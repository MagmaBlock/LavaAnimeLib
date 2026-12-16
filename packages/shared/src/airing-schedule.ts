export type AiringWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface AiringScheduleItem {
  bgmid: number | null;
  animeId: number | null;
  inSite: boolean;
  name: string;
  originalName: string | null;
  poster: string | null;
  ratingScore: number | null;
  ratingRank: number | null;
  weekday: AiringWeekday | null;
  airDate: string | null;
  airTime: string | null;
  latestEpisode: string | null;
  latestUpdatedAt: string | null;
  updatedToday: boolean;
  isFollowed: boolean;
  followStatus: 0 | 1 | 2 | null;
  bangumiUrl: string | null;
}

export interface AiringScheduleDay {
  weekday: AiringWeekday;
  label: string;
  date: string;
  isToday: boolean;
  items: AiringScheduleItem[];
}

export interface AiringScheduleData {
  generatedAt: string;
  timezone: "Asia/Shanghai";
  today: string;
  season: { year: string; type: string };
  stale: boolean;
  source: "bangumi" | "snapshot" | "local";
  days: AiringScheduleDay[];
  unscheduled: AiringScheduleItem[];
}
