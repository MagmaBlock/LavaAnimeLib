import { describe, it, expect } from "vitest";
import {
  DEFAULT_DANDANPLAY_BASE_URL,
  DanmakuBaseUrlError,
  convertDdpComments,
  convertDdpMode,
  normalizeBaseUrl,
  tryNormalizeBaseUrl,
  joinUpstreamUrl,
  isOfficialDandanplayHost,
  parseBangumiSubjectId,
  parseDdpColor,
  parseDdpComment,
  stripDanmakuDecorations,
  parseDanmuApiAnimeTitle,
  cleanTitleForSearch,
  normalizeTitleForScore,
  tokenSetSimilarity,
  extractEpisodeNumberFromTitle,
  parseSeasonFromTitle,
  scoreAnimeCandidate,
  DANMAKU_SCORE_THRESHOLD,
} from "../../common/tools/danmaku.js";

describe("normalizeBaseUrl", () => {
  it("官方地址自动去尾斜杠与误粘贴的 /api/v2", () => {
    expect(normalizeBaseUrl("https://api.dandanplay.net")).toBe(
      DEFAULT_DANDANPLAY_BASE_URL,
    );
    expect(normalizeBaseUrl("  https://api.dandanplay.net/  ")).toBe(
      "https://api.dandanplay.net",
    );
    expect(normalizeBaseUrl("https://api.dandanplay.net/api/v2")).toBe(
      "https://api.dandanplay.net",
    );
    expect(normalizeBaseUrl("https://api.dandanplay.net/api/v2/")).toBe(
      "https://api.dandanplay.net",
    );
  });

  it("保留自建 danmu_api 的 /<TOKEN> 路径前缀", () => {
    expect(normalizeBaseUrl("http://127.0.0.1:9321/my-token/")).toBe(
      "http://127.0.0.1:9321/my-token",
    );
    expect(normalizeBaseUrl("http://127.0.0.1:9321/my-token/api/v2")).toBe(
      "http://127.0.0.1:9321/my-token",
    );
    expect(normalizeBaseUrl("http://127.0.0.1:9321/my-token/api/v2/")).toBe(
      "http://127.0.0.1:9321/my-token",
    );
  });

  it("允许 localhost / 127.0.0.1 / Docker 服务名 / 私网地址", () => {
    expect(normalizeBaseUrl("http://localhost:9321/token")).toBe(
      "http://localhost:9321/token",
    );
    expect(normalizeBaseUrl("http://127.0.0.1:9321")).toBe(
      "http://127.0.0.1:9321",
    );
    expect(normalizeBaseUrl("http://danmu-api:9321/token")).toBe(
      "http://danmu-api:9321/token",
    );
    expect(normalizeBaseUrl("http://192.168.1.10:9321/token")).toBe(
      "http://192.168.1.10:9321/token",
    );
    expect(normalizeBaseUrl("http://10.0.0.5:9321")).toBe("http://10.0.0.5:9321");
    expect(normalizeBaseUrl("http://172.16.0.2:9321/t")).toBe(
      "http://172.16.0.2:9321/t",
    );
  });

  it("拒绝空值、非 http(s) 协议、query、hash、userinfo", () => {
    expect(() => normalizeBaseUrl("")).toThrow(DanmakuBaseUrlError);
    expect(() => normalizeBaseUrl("   ")).toThrow(DanmakuBaseUrlError);
    expect(() => normalizeBaseUrl("ftp://example.com")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("file:///etc/passwd")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("api.dandanplay.net")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("http://example.com?a=1")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("http://example.com/#hash")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("http://user:pass@example.com")).toThrow(
      DanmakuBaseUrlError,
    );
    expect(() => normalizeBaseUrl("http://user@example.com")).toThrow(
      DanmakuBaseUrlError,
    );
  });

  it("超长地址被拒绝", () => {
    expect(() => normalizeBaseUrl(`https://example.com/${"a".repeat(300)}`)).toThrow(
      DanmakuBaseUrlError,
    );
  });
});

describe("tryNormalizeBaseUrl", () => {
  it("脏数据回退默认官方地址", () => {
    expect(tryNormalizeBaseUrl(null)).toBe(DEFAULT_DANDANPLAY_BASE_URL);
    expect(tryNormalizeBaseUrl("")).toBe(DEFAULT_DANDANPLAY_BASE_URL);
    expect(tryNormalizeBaseUrl(123)).toBe(DEFAULT_DANDANPLAY_BASE_URL);
    expect(tryNormalizeBaseUrl("ftp://x")).toBe(DEFAULT_DANDANPLAY_BASE_URL);
    expect(tryNormalizeBaseUrl("http://127.0.0.1:9321/t/")).toBe(
      "http://127.0.0.1:9321/t",
    );
  });
});

describe("joinUpstreamUrl", () => {
  it("显式字符串拼接保留 /<TOKEN> 前缀，绝不吞掉路径", () => {
    expect(joinUpstreamUrl("http://127.0.0.1:9321/my-token", "/api/v2/match")).toBe(
      "http://127.0.0.1:9321/my-token/api/v2/match",
    );
    expect(
      joinUpstreamUrl("http://127.0.0.1:9321/my-token/", "api/v2/search/anime"),
    ).toBe("http://127.0.0.1:9321/my-token/api/v2/search/anime");
    expect(
      joinUpstreamUrl("http://127.0.0.1:9321/my-token/api/v2", "/api/v2/comment/1"),
    ).toBe("http://127.0.0.1:9321/my-token/api/v2/comment/1");
    expect(joinUpstreamUrl("https://api.dandanplay.net/", "/api/v2/match")).toBe(
      "https://api.dandanplay.net/api/v2/match",
    );
  });
});

describe("isOfficialDandanplayHost", () => {
  it("仅精确匹配 api.dandanplay.net", () => {
    expect(isOfficialDandanplayHost("https://api.dandanplay.net")).toBe(true);
    expect(isOfficialDandanplayHost("https://API.DANDANPLAY.NET/")).toBe(true);
    expect(isOfficialDandanplayHost("https://api.dandanplay.net.evil.com")).toBe(
      false,
    );
    expect(isOfficialDandanplayHost("http://127.0.0.1:9321/api.dandanplay.net")).toBe(
      false,
    );
    expect(isOfficialDandanplayHost("not-a-url")).toBe(false);
  });
});

describe("parseBangumiSubjectId", () => {
  it("解析 bangumi.tv / bgm.tv 条目 ID", () => {
    expect(parseBangumiSubjectId("https://bangumi.tv/subject/123456")).toBe(
      123456,
    );
    expect(parseBangumiSubjectId("https://bgm.tv/subject/42/")).toBe(42);
    expect(parseBangumiSubjectId("https://example.com/subject/123")).toBeNull();
    expect(parseBangumiSubjectId("")).toBeNull();
    expect(parseBangumiSubjectId(null)).toBeNull();
  });
});

describe("parseDdpColor / convertDdpMode", () => {
  it("十进制颜色转 #rrggbb", () => {
    expect(parseDdpColor(16777215)).toBe("#ffffff");
    expect(parseDdpColor(255)).toBe("#0000ff");
    expect(parseDdpColor(0)).toBe("#000000");
    expect(parseDdpColor(-1)).toBe("#ffffff");
    expect(parseDdpColor(0x1000000)).toBe("#ffffff");
    expect(parseDdpColor(Number.NaN)).toBe("#ffffff");
  });

  it("弹弹play 模式映射到前端 0 滚动 / 1 顶部 / 2 底部", () => {
    expect(convertDdpMode(1)).toBe(0);
    expect(convertDdpMode(2)).toBe(0);
    expect(convertDdpMode(3)).toBe(0);
    expect(convertDdpMode(6)).toBe(0);
    expect(convertDdpMode(5)).toBe(1);
    expect(convertDdpMode(4)).toBe(2);
  });
});

describe("parseDdpComment / convertDdpComments", () => {
  it("解析合法条目并忽略非法条目", () => {
    expect(parseDdpComment({ p: "1.5,1,16777215,0", m: "弹幕" })).toEqual({
      time: 1.5,
      mode: 0,
      color: "#ffffff",
      text: "弹幕",
    });
    expect(parseDdpComment({ p: "2,5,255,0", m: "顶部" })).toMatchObject({
      mode: 1,
      color: "#0000ff",
    });
    expect(parseDdpComment({ p: "3,4,0,0", m: "底部" })).toMatchObject({
      mode: 2,
      color: "#000000",
    });
    expect(parseDdpComment({ p: "1,1,0,0", m: "   " })).toBeNull();
    expect(parseDdpComment({ p: "bad", m: "x" })).toBeNull();
    expect(parseDdpComment({ p: "-1,1,0,0", m: "x" })).toBeNull();
    expect(parseDdpComment({ p: "1,1", m: "x" })).toBeNull();
    expect(parseDdpComment({ m: "无 p" })).toBeNull();
  });

  it("转换并过滤非法条目后按时间升序", () => {
    const result = convertDdpComments([
      { p: "5,1,16777215,0", m: "后" },
      { p: "bad", m: "坏" },
      { p: "1,5,255,0", m: "前" },
      { p: "3,4,0,0", m: "" },
    ]);
    expect(result).toEqual([
      { time: 1, mode: 1, color: "#0000ff", text: "前" },
      { time: 5, mode: 0, color: "#ffffff", text: "后" },
    ]);
    expect(convertDdpComments(null)).toEqual([]);
    expect(convertDdpComments(undefined)).toEqual([]);
  });
});

describe("stripDanmakuDecorations 清洗 danmu_api 生成角标与计数", () => {
  const HAIR = "\u200a";
  const VS = "\ufe0f";

  it("剥离尾部 ♡N / 🔥N 点赞角标（含 hair space 与变体选择符）", () => {
    expect(stripDanmakuDecorations(`好！${HAIR}${VS}♡14`)).toBe("好！");
    expect(stripDanmakuDecorations(`好耶！${HAIR}x${HAIR}5${HAIR}${VS}♡33`)).toBe(
      "好耶！",
    );
    expect(stripDanmakuDecorations(`这集太神了${HAIR}🔥312`)).toBe("这集太神了");
    expect(stripDanmakuDecorations(`封神${HAIR}🔥3.7k`)).toBe("封神");
    expect(stripDanmakuDecorations(`好${HAIR}♡1.2k`)).toBe("好");
  });

  it("剥离尾部重复计数 x N / ×N（兼容普通空格与 hair space）", () => {
    expect(stripDanmakuDecorations(`打卡${HAIR}x${HAIR}10`)).toBe("打卡");
    expect(stripDanmakuDecorations("打卡 x 10")).toBe("打卡");
    expect(stripDanmakuDecorations("打卡 ×10")).toBe("打卡");
    expect(
      stripDanmakuDecorations(`让我想到了一个4字游戏${HAIR}x${HAIR}2`),
    ).toBe("让我想到了一个4字游戏");
  });

  it("循环剥离多个叠加后缀", () => {
    expect(
      stripDanmakuDecorations(
        `好耶！${HAIR}x${HAIR}5${HAIR}${VS}♡33${HAIR}x${HAIR}2`,
      ),
    ).toBe("好耶！");
  });

  it("正文里的 ♡ / 🔥 / x 绝不误伤", () => {
    expect(stripDanmakuDecorations("我♡芙莉莲")).toBe("我♡芙莉莲");
    expect(stripDanmakuDecorations("Hunter x Hunter")).toBe("Hunter x Hunter");
    expect(stripDanmakuDecorations("1+1=2")).toBe("1+1=2");
    expect(stripDanmakuDecorations("x 2 开局")).toBe("x 2 开局");
    expect(stripDanmakuDecorations("♡芙莉莲♡")).toBe("♡芙莉莲♡");
    expect(stripDanmakuDecorations("太🔥了")).toBe("太🔥了");
    expect(stripDanmakuDecorations("x2")).toBe("x2");
    expect(stripDanmakuDecorations("普通弹幕")).toBe("普通弹幕");
  });

  it("parseDdpComment / convertDdpComments 默认清洗，清洗后为空则丢弃", () => {
    expect(
      parseDdpComment({
        p: "1.5,5,16777215,0",
        m: `好！${HAIR}${VS}♡14`,
      }),
    ).toMatchObject({ text: "好！", mode: 1 });
    expect(
      parseDdpComment({
        p: "2,5,255,0",
        m: `让我想到了一个4字游戏${HAIR}x${HAIR}2`,
      }),
    ).toMatchObject({ text: "让我想到了一个4字游戏" });
    expect(
      parseDdpComment({ p: "3,4,0,0", m: `${HAIR}${VS}♡14` }),
    ).toBeNull();
    expect(
      convertDdpComments([
        { p: "1.5,1,16777215,0", m: `好耶！${HAIR}x${HAIR}5${HAIR}${VS}♡33` },
        { p: "2,5,255,0", m: `只有角标${HAIR}🔥312` },
        { p: "3,4,0,0", m: `${HAIR}x${HAIR}10` },
      ]),
    ).toEqual([
      expect.objectContaining({ text: "好耶！" }),
      expect.objectContaining({ text: "只有角标" }),
    ]);
  });
});

describe("parseDanmuApiAnimeTitle", () => {
  it("解析 标题 (年份)【类型】from 来源 完整后缀", () => {
    expect(
      parseDanmuApiAnimeTitle("测试番剧A (2024)【动漫】from bahamut"),
    ).toEqual({
      title: "测试番剧A",
      year: 2024,
      source: "bahamut",
      typeDescription: "动漫",
    });
  });

  it("兼容 (N/A) 年份、缺失来源、缺失类型与纯标题", () => {
    expect(parseDanmuApiAnimeTitle("测试番剧 (N/A)【动漫】from bilibili")).toEqual({
      title: "测试番剧",
      year: null,
      source: "bilibili",
      typeDescription: "动漫",
    });
    expect(parseDanmuApiAnimeTitle("测试番剧 (2024)")).toEqual({
      title: "测试番剧",
      year: 2024,
      source: null,
      typeDescription: null,
    });
    expect(parseDanmuApiAnimeTitle("测试番剧")).toEqual({
      title: "测试番剧",
      year: null,
      source: null,
      typeDescription: null,
    });
    expect(parseDanmuApiAnimeTitle("")).toEqual({
      title: "",
      year: null,
      source: null,
      typeDescription: null,
    });
    expect(parseDanmuApiAnimeTitle(null).title).toBe("");
  });
});

describe("标题清理与相似度", () => {
  it("cleanTitleForSearch 去掉发布组技术标签，不误伤正文", () => {
    expect(cleanTitleForSearch("测试番剧E [BDRip]")).toBe("测试番剧E");
    expect(cleanTitleForSearch("测试番剧F [NSFW]")).toBe("测试番剧F");
    expect(cleanTitleForSearch("测试番剧 [1080p][简中]")).toBe("测试番剧");
    expect(cleanTitleForSearch("标题 [某组] 正片")).toBe("标题 [某组] 正片");
    expect(cleanTitleForSearch(null)).toBe("");
  });

  it("normalizeTitleForScore 去空白标点并小写", () => {
    expect(normalizeTitleForScore(" 测试 番剧-A！")).toBe("测试番剧a");
    expect(normalizeTitleForScore(null)).toBe("");
  });

  it("tokenSetSimilarity 对中文做字符二元组 Dice 相似度", () => {
    expect(tokenSetSimilarity("测试番剧A", "测试番剧A")).toBe(1);
    expect(tokenSetSimilarity("测试番剧A", "测试番剧B")).toBeGreaterThan(0.5);
    expect(tokenSetSimilarity("测试番剧A", "完全无关")).toBe(0);
    expect(tokenSetSimilarity("", "测试")).toBe(0);
    expect(tokenSetSimilarity("A", "A")).toBe(1);
  });
});

describe("extractEpisodeNumberFromTitle", () => {
  it("支持第X话 / 第X集 / S01E03 / EP3 / 独立数字", () => {
    expect(extractEpisodeNumberFromTitle("第3话 开始")).toBe("3");
    expect(extractEpisodeNumberFromTitle("第 12 集")).toBe("12");
    expect(extractEpisodeNumberFromTitle("S01E03")).toBe("03");
    expect(extractEpisodeNumberFromTitle("EP3")).toBe("3");
    expect(extractEpisodeNumberFromTitle("Episode 7")).toBe("7");
    expect(extractEpisodeNumberFromTitle("第 3.5 话")).toBe("3.5");
    expect(extractEpisodeNumberFromTitle("12")).toBe("12");
    expect(extractEpisodeNumberFromTitle("无集号标题")).toBeNull();
    expect(extractEpisodeNumberFromTitle("")).toBeNull();
    expect(extractEpisodeNumberFromTitle(null)).toBeNull();
  });
});

describe("parseSeasonFromTitle", () => {
  it("识别阿拉伯数字季号与英文季号", () => {
    expect(parseSeasonFromTitle("测试番剧 第2季")).toBe(2);
    expect(parseSeasonFromTitle("第 2 季")).toBe(2);
    expect(parseSeasonFromTitle("测试番剧 第3期")).toBe(3);
    expect(parseSeasonFromTitle("测试番剧 第2部")).toBe(2);
    expect(parseSeasonFromTitle("测试番剧 Season 3")).toBe(3);
    expect(parseSeasonFromTitle("测试番剧 S2")).toBe(2);
    expect(parseSeasonFromTitle("测试番剧 S03")).toBe(3);
    expect(parseSeasonFromTitle("测试番剧 Part 2")).toBe(2);
  });

  it("识别中文数字季/期/部，覆盖日文第3期与真实季名", () => {
    expect(parseSeasonFromTitle("药屋少女的呢喃 第三季")).toBe(3);
    expect(parseSeasonFromTitle("薬屋のひとりごと 第3期")).toBe(3);
    expect(parseSeasonFromTitle("测试番剧 第一季")).toBe(1);
    expect(parseSeasonFromTitle("测试番剧 第二季")).toBe(2);
    expect(parseSeasonFromTitle("测试番剧 第三期")).toBe(3);
    expect(parseSeasonFromTitle("测试番剧 第一部")).toBe(1);
    expect(parseSeasonFromTitle("测试番剧 第二部")).toBe(2);
    expect(parseSeasonFromTitle("测试番剧 第十季")).toBe(10);
    expect(parseSeasonFromTitle("测试番剧 第十一季")).toBe(11);
    expect(parseSeasonFromTitle("测试番剧 第十二季")).toBe(12);
    expect(parseSeasonFromTitle("测试番剧 第二十季")).toBe(20);
    expect(parseSeasonFromTitle("测试番剧 第二十三季")).toBe(23);
  });

  it("无季号、零季号、非季号集数标记返回 null，S01E03 不误判为季号", () => {
    expect(parseSeasonFromTitle("测试番剧")).toBeNull();
    expect(parseSeasonFromTitle("第0季")).toBeNull();
    expect(parseSeasonFromTitle("第零季")).toBeNull();
    expect(parseSeasonFromTitle("第一话")).toBeNull();
    expect(parseSeasonFromTitle("第3话剧")).toBeNull();
    expect(parseSeasonFromTitle("S01E03")).toBeNull();
    expect(parseSeasonFromTitle("")).toBeNull();
    expect(parseSeasonFromTitle(null)).toBeNull();
  });
});

describe("scoreAnimeCandidate", () => {
  it("标题精确 + 年份相同 + 集数覆盖 + bgm 一致给予最高加权", () => {
    const score = scoreAnimeCandidate(
      {
        title: "测试番剧A",
        year: 2024,
        episodeCount: 12,
        bgmSubjectId: 123456,
      },
      {
        titles: ["测试番剧A", "テストA"],
        year: 2024,
        bgmID: 123456,
        episodeInSeason: 5,
      },
    );
    expect(score).toBe(60 + 20 + 5 + 1000);
  });

  it("bgm 不一致强惩罚，标题包含只给 30 分", () => {
    const mismatch = scoreAnimeCandidate(
      {
        title: "测试番剧A",
        year: 2024,
        bgmSubjectId: 999,
      },
      {
        titles: ["测试番剧A"],
        year: 2024,
        bgmID: 123456,
      },
    );
    expect(mismatch).toBe(60 + 20 - 200);

    const contains = scoreAnimeCandidate(
      {
        title: "测试番剧A 特别篇",
        year: 2024,
        episodeCount: 12,
      },
      {
        titles: ["测试番剧A"],
        year: 2024,
        episodeInSeason: 3,
      },
    );
    expect(contains).toBe(30 + 20 + 5);
  });

  it("别名可命中；年份相差 1 年 +5，相差超过 1 年 -15", () => {
    const alias = scoreAnimeCandidate(
      {
        title: "原名",
        aliases: ["测试番剧A"],
        year: 2025,
      },
      {
        titles: ["测试番剧A"],
        year: 2024,
      },
    );
    expect(alias).toBe(60 + 5);

    const far = scoreAnimeCandidate(
      {
        title: "测试番剧A",
        year: 2010,
      },
      {
        titles: ["测试番剧A"],
        year: 2024,
      },
    );
    expect(far).toBe(60 - 15);
  });

  it("动漫常用弹幕平台加权排序且不抬高低置信候选：bilibili > bahamut > dandan > 综合视频 > migu > 360", () => {
    const scoreWithSource = (source?: string | null) =>
      scoreAnimeCandidate(
        {
          title: "测试番剧A",
          year: 2024,
          episodeCount: 12,
          source,
        },
        {
          titles: ["测试番剧A"],
          year: 2024,
          episodeInSeason: 1,
        },
      );

    const base = scoreWithSource(null);
    expect(scoreWithSource("migu")).toBe(base);
    expect(scoreWithSource("360")).toBe(base - 2);
    expect(scoreWithSource("youku")).toBe(base + 4);
    expect(scoreWithSource("tencent")).toBe(base + 5);
    expect(scoreWithSource("iqiyi")).toBe(base + 6);
    expect(scoreWithSource("dandan")).toBe(base + 9);
    expect(scoreWithSource("bahamut")).toBe(base + 10);
    expect(scoreWithSource("gamer")).toBe(base + 10);
    expect(scoreWithSource("bilibili")).toBe(base + 12);
    expect(scoreWithSource("bilibili")).toBeGreaterThan(scoreWithSource("bahamut"));
    expect(scoreWithSource("bahamut")).toBeGreaterThan(scoreWithSource("dandan"));
    expect(scoreWithSource("dandan")).toBeGreaterThan(scoreWithSource("iqiyi"));
    expect(scoreWithSource("youku")).toBeGreaterThan(scoreWithSource("migu"));
    expect(scoreWithSource("migu")).toBeGreaterThan(scoreWithSource("360"));
    // 仅靠渠道加成不能把明显不相关的低置信候选抬过匹配阈值（35）
    const lowConfidence = scoreAnimeCandidate(
      { title: "完全无关的故事", year: 1990, episodeCount: 2, source: "bilibili" },
      { titles: ["测试番剧A"], year: 2024, episodeInSeason: 1 },
    );
    expect(lowConfidence).toBeLessThan(35);
  });

  it("相似度低且不包含时低于匹配阈值", () => {
    const score = scoreAnimeCandidate(
      { title: "完全无关的另一个故事" },
      { titles: ["测试番剧A"] },
    );
    expect(score).toBeLessThan(DANMAKU_SCORE_THRESHOLD);
    expect(DANMAKU_SCORE_THRESHOLD).toBe(35);
  });
});
