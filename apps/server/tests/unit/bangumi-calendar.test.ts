import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetBangumiCalendar, mockGetSiteSetting, mockSetSiteSetting, mockLogger } = vi.hoisted(() => ({
  mockGetBangumiCalendar: vi.fn(),
  mockGetSiteSetting: vi.fn(),
  mockSetSiteSetting: vi.fn(),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../../services/v2/bangumi/api.js", () => ({
  getBangumiCalendar: mockGetBangumiCalendar,
}));
vi.mock("../../services/v2/site/setting.js", () => ({
  getSiteSetting: mockGetSiteSetting,
  setSiteSetting: mockSetSiteSetting,
}));
vi.mock("../../common/tools/logger.js", () => ({ log: mockLogger }));

import {
  CALENDAR_FAILURE_BACKOFF_MS,
  CALENDAR_SNAPSHOT_KEY,
  CALENDAR_SNAPSHOT_MAX_AGE_MS,
  CALENDAR_TTL_MS,
  getBangumiCalendar,
  normalizeBangumiCalendar,
  resetBangumiCalendarCacheForTest,
} from "../../services/v2/bangumi/calendar.js";
import {
  isPublicSiteSetting,
  publicSiteSettingKeys,
} from "../../schemas/v2/site/setting.js";

const NOW = new Date("2026-12-17T00:00:00.000Z");

function rawCalendar() {
  return [
    {
      weekday: { id: 1, en: "Mon" },
      items: [
        {
          id: 101,
          name: "Anime A",
          name_cn: "番剧A",
          images: { large: "https://lain.bgm.tv/pic/cover/l/a.jpg" },
          rating: { score: 7.5, rank: 1200 },
          air_date: "2026-12-17",
        },
        { id: 101, name: "Anime A duplicate" },
        { id: "bad", name: "Bad Id" },
        { id: 102, name: "", name_cn: "", images: null },
      ],
    },
    {
      weekday: { id: 7, en: "Sun" },
      items: [
        {
          id: 201,
          name: "Anime B",
          images: { common: "https://lain.bgm.tv/pic/cover/c/b.jpg" },
          rating_score: 8.1,
        },
      ],
    },
    {
      weekday: { id: 8, en: "Invalid" },
      items: [{ id: 301, name: "Invalid weekday" }],
    },
    { weekday: { id: 2, en: "Tue" }, items: [] },
  ];
}

function snapshotWith(fetchedAt: number) {
  return {
    fetchedAt,
    weekdays: [
      {
        weekday: 1,
        items: [{ id: 301, name: "Snapshot Anime", name_cn: "快照番剧", images: null, ratingScore: null, ratingRank: null, date: null }],
      },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  resetBangumiCalendarCacheForTest();
  mockGetSiteSetting.mockResolvedValue(null);
  mockSetSiteSetting.mockResolvedValue(true);
  mockGetBangumiCalendar.mockResolvedValue(rawCalendar());
});

afterEach(() => {
  resetBangumiCalendarCacheForTest();
  vi.useRealTimers();
});

describe("normalizeBangumiCalendar", () => {
  it("按 ISO 星期 1-7 归一化条目并过滤非法数据", () => {
    const weekdays = normalizeBangumiCalendar(rawCalendar());
    expect(weekdays).toHaveLength(2);

    const monday = weekdays?.[0];
    expect(monday?.weekday).toBe(1);
    expect(monday?.items).toHaveLength(1);
    expect(monday?.items[0]).toEqual({
      id: 101,
      name: "Anime A",
      name_cn: "番剧A",
      images: {
        large: "https://lain.bgm.tv/pic/cover/l/a.jpg",
        common: null,
        medium: null,
        small: null,
        grid: null,
      },
      ratingScore: 7.5,
      ratingRank: 1200,
      date: "2026-12-17",
    });

    const sunday = weekdays?.[1];
    expect(sunday?.weekday).toBe(7);
    expect(sunday?.items[0]).toMatchObject({
      id: 201,
      name: "Anime B",
      name_cn: null,
      ratingScore: 8.1,
      ratingRank: null,
      date: null,
    });
  });

  it("无有效条目或非数组时返回 null", () => {
    expect(normalizeBangumiCalendar([])).toBeNull();
    expect(normalizeBangumiCalendar(null)).toBeNull();
    expect(normalizeBangumiCalendar("bad")).toBeNull();
    expect(
      normalizeBangumiCalendar([{ weekday: { id: 1 }, items: [{ id: 0, name: "x" }] }])
    ).toBeNull();
  });
});

describe("getBangumiCalendar", () => {
  it("首次获取成功后 6 小时内命中内存缓存", async () => {
    const first = await getBangumiCalendar();
    expect(first?.source).toBe("bangumi");
    expect(first?.stale).toBe(false);
    expect(first?.weekdays).toHaveLength(2);
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);
    expect(mockSetSiteSetting).toHaveBeenCalledWith(
      CALENDAR_SNAPSHOT_KEY,
      expect.objectContaining({
        fetchedAt: NOW.getTime(),
        weekdays: first?.weekdays,
      })
    );

    vi.advanceTimersByTime(CALENDAR_TTL_MS - 1);
    const cached = await getBangumiCalendar();
    expect(cached?.source).toBe("bangumi");
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await getBangumiCalendar();
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(2);
  });

  it("并发请求只发起一次 Bangumi 请求", async () => {
    let resolveFetch: (value: unknown) => void = () => {};
    mockGetBangumiCalendar.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    const first = getBangumiCalendar();
    const second = getBangumiCalendar();
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);

    resolveFetch(rawCalendar());
    const [a, b] = await Promise.all([first, second]);
    expect(a?.weekdays).toEqual(b?.weekdays);
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);
  });

  it("Bangumi 失败时回退到 settings 中的快照并进入失败退避", async () => {
    const snapshot = snapshotWith(NOW.getTime() - 60 * 60 * 1000);
    mockGetSiteSetting.mockResolvedValue(snapshot);
    mockGetBangumiCalendar.mockRejectedValue(new Error("bangumi down"));

    const result = await getBangumiCalendar();
    expect(result).toMatchObject({
      stale: true,
      source: "snapshot",
      fetchedAt: snapshot.fetchedAt,
    });
    expect(result?.weekdays[0]?.items[0]?.id).toBe(301);
    expect(mockSetSiteSetting).not.toHaveBeenCalled();

    vi.advanceTimersByTime(CALENDAR_FAILURE_BACKOFF_MS - 1);
    const backedOff = await getBangumiCalendar();
    expect(backedOff?.source).toBe("snapshot");
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    mockGetBangumiCalendar.mockResolvedValue(rawCalendar());
    const recovered = await getBangumiCalendar();
    expect(recovered?.source).toBe("bangumi");
    expect(recovered?.stale).toBe(false);
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(2);
  });

  it("Bangumi 返回无效数据时同样降级且不写入内存缓存", async () => {
    mockGetBangumiCalendar.mockResolvedValueOnce([]);
    const result = await getBangumiCalendar();
    expect(result).toBeNull();
    expect(mockLogger.warn).toHaveBeenCalled();

    vi.advanceTimersByTime(CALENDAR_FAILURE_BACKOFF_MS);
    mockGetBangumiCalendar.mockResolvedValueOnce(rawCalendar());
    const retry = await getBangumiCalendar();
    expect(retry?.source).toBe("bangumi");
  });

  it("超过 7 天的快照不再用于降级", async () => {
    mockGetSiteSetting.mockResolvedValue(
      snapshotWith(NOW.getTime() - CALENDAR_SNAPSHOT_MAX_AGE_MS - 1)
    );
    mockGetBangumiCalendar.mockRejectedValue(new Error("down"));

    const result = await getBangumiCalendar();
    expect(result).toBeNull();
  });

  it("7 天内的快照仍可用于降级", async () => {
    mockGetSiteSetting.mockResolvedValue(
      snapshotWith(NOW.getTime() - CALENDAR_SNAPSHOT_MAX_AGE_MS)
    );
    mockGetBangumiCalendar.mockRejectedValue(new Error("down"));

    const result = await getBangumiCalendar();
    expect(result?.source).toBe("snapshot");
  });

  it("读取快照异常时安全降级为 null", async () => {
    mockGetSiteSetting.mockRejectedValue(new Error("db down"));
    mockGetBangumiCalendar.mockRejectedValue(new Error("boom"));

    const result = await getBangumiCalendar();
    expect(result).toBeNull();
  });
});

describe("日历快照键的私有性", () => {
  it("bangumi_calendar_snapshot 不在公开设置白名单中", () => {
    expect((publicSiteSettingKeys as readonly string[]).includes(CALENDAR_SNAPSHOT_KEY)).toBe(false);
    expect(isPublicSiteSetting(CALENDAR_SNAPSHOT_KEY)).toBe(false);
  });
});
