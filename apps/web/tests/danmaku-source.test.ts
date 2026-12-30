import { describe, it, expect } from "vitest";
import {
  DANMAKU_CHANNEL_OPTIONS,
  DANMAKU_CORE_SOURCES,
  DANMAKU_SOURCE_LABELS,
  DEFAULT_DANMAKU_ALLOWED_SOURCES,
  canonicalDanmakuSource,
  getDanmakuSourceBonus,
  getDanmakuSourceLabel,
  isAnimeCoreDanmakuSource,
  isDanmakuSourceAllowed,
  isPreferredDanmakuSource,
  normalizeDanmakuAllowedSources,
} from "@lavaanime/shared";

describe("弹幕渠道中文名与优先排序", () => {
  it("常见渠道全部映射为标准中文名，空值省略、未知兜底", () => {
    expect(getDanmakuSourceLabel("bilibili")).toBe("哔哩哔哩");
    expect(getDanmakuSourceLabel("bilibili1")).toBe("哔哩哔哩");
    expect(getDanmakuSourceLabel("bahamut")).toBe("巴哈姆特");
    expect(getDanmakuSourceLabel("gamer")).toBe("巴哈姆特");
    expect(getDanmakuSourceLabel("dandanplay")).toBe("弹弹play");
    expect(getDanmakuSourceLabel("tencent")).toBe("腾讯视频");
    expect(getDanmakuSourceLabel("qq")).toBe("腾讯视频");
    expect(getDanmakuSourceLabel("iqiyi")).toBe("爱奇艺");
    expect(getDanmakuSourceLabel("youku")).toBe("优酷");
    expect(getDanmakuSourceLabel("mgtv")).toBe("芒果TV");
    expect(getDanmakuSourceLabel("imgo")).toBe("芒果TV");
    expect(getDanmakuSourceLabel("migu")).toBe("咪咕视频");
    expect(getDanmakuSourceLabel("360")).toBe("360影视");
    expect(getDanmakuSourceLabel("acfun")).toBe("AcFun");
    expect(getDanmakuSourceLabel("renren")).toBe("人人视频");
    expect(getDanmakuSourceLabel("hanjutv")).toBe("韩剧TV");
    expect(getDanmakuSourceLabel("sohu")).toBe("搜狐视频");
    expect(getDanmakuSourceLabel("leshi")).toBe("乐视视频");
    expect(getDanmakuSourceLabel("pptv")).toBe("PPTV");
    expect(getDanmakuSourceLabel(" MIGU ")).toBe("咪咕视频");
    expect(getDanmakuSourceLabel("")).toBe("");
    expect(getDanmakuSourceLabel(null)).toBe("");
    expect(getDanmakuSourceLabel("unknown-x")).toBe("其他平台");
    // 内部渠道代码不得原样透出给用户；合法品牌名（如 AcFun / 弹弹play）保留官方写法
    for (const rawCode of ["migu", "360", "bilibili", "bilibili1", "bahamut", "gamer", "dandan", "tencent", "qq", "iqiyi", "youku", "mgtv", "imgo", "renren", "hanjutv", "sohu", "leshi"]) {
      const label = getDanmakuSourceLabel(rawCode);
      expect(label).not.toBe(rawCode);
      // 「360影视」中的 360 是品牌数字本身，其余内部英文代码不得原样混入中文名
      if (rawCode !== "360") {
        expect(label.toLowerCase()).not.toContain(rawCode.toLowerCase());
      }
    }
    expect(Object.keys(DANMAKU_SOURCE_LABELS).length).toBeGreaterThan(25);
  });

  it("动漫原生平台优先，migu / 360 不优先", () => {
    for (const source of ["bilibili", "bilibili1", "bahamut", "gamer", "dandan", "dandanplay"]) {
      expect(isPreferredDanmakuSource(source)).toBe(true);
    }
    for (const source of ["migu", "360", "tencent", "youku", "iqiyi"]) {
      expect(isPreferredDanmakuSource(source)).toBe(false);
    }
    // 无渠道（官方弹弹play / 旧上游）信任自动匹配
    expect(isPreferredDanmakuSource(null)).toBe(true);
    expect(isPreferredDanmakuSource("")).toBe(true);
  });

  it("渠道加权保持动漫平台梯队且幅度温和", () => {
    const bonus = getDanmakuSourceBonus;
    expect(bonus("bilibili")).toBeGreaterThan(bonus("bahamut"));
    expect(bonus("bahamut")).toBeGreaterThan(bonus("dandan"));
    expect(bonus("dandan")).toBeGreaterThan(bonus("iqiyi"));
    expect(bonus("iqiyi")).toBeGreaterThan(bonus("tencent"));
    expect(bonus("tencent")).toBeGreaterThan(bonus("youku"));
    expect(bonus("youku")).toBeGreaterThan(bonus("migu"));
    expect(bonus("migu")).toBeGreaterThan(bonus("360"));
    expect(bonus(null)).toBe(0);
    expect(bonus("unknown-x")).toBe(0);
    // 加成上限小于标题精确匹配与年份主分（80），不会压倒标题置信
    expect(bonus("bilibili")).toBeLessThanOrEqual(15);
  });
});

describe("弹幕渠道白名单 allowedSources", () => {
  it("默认推荐 7 源：二次元核心 + 正版兜底，不含 360 / migu / imgo / 搜狐等杂源", () => {
    expect([...DEFAULT_DANMAKU_ALLOWED_SOURCES]).toEqual([
      "bilibili",
      "bahamut",
      "dandan",
      "tencent",
      "iqiyi",
      "youku",
      "renren",
    ]);
    for (const noisy of ["360", "migu", "imgo", "sohu", "leshi", "hanjutv"]) {
      expect(DEFAULT_DANMAKU_ALLOWED_SOURCES).not.toContain(noisy);
      expect(isDanmakuSourceAllowed(noisy, DEFAULT_DANMAKU_ALLOWED_SOURCES)).toBe(
        false,
      );
    }
    expect(isDanmakuSourceAllowed("bilibili", DEFAULT_DANMAKU_ALLOWED_SOURCES)).toBe(
      true,
    );
    expect(isDanmakuSourceAllowed("bilibili1", DEFAULT_DANMAKU_ALLOWED_SOURCES)).toBe(
      true,
    );
    expect(isDanmakuSourceAllowed("gamer", DEFAULT_DANMAKU_ALLOWED_SOURCES)).toBe(
      true,
    );
  });

  it("缺失/非法回退默认 7 源，显式空数组保留为全部允许，去重并归一别名", () => {
    expect(normalizeDanmakuAllowedSources(undefined)).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeDanmakuAllowedSources(null)).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeDanmakuAllowedSources("bad")).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeDanmakuAllowedSources([])).toEqual([]);
    expect(
      normalizeDanmakuAllowedSources([
        "bilibili1",
        " GAMER ",
        "dandanplay",
        "qq",
        "mgtv",
        "bilibili",
        "letv",
      ]),
    ).toEqual(["bilibili", "bahamut", "dandan", "tencent", "imgo", "leshi"]);
    expect(isDanmakuSourceAllowed("migu", [])).toBe(true);
    expect(isDanmakuSourceAllowed("migu", undefined)).toBe(true);
    expect(isDanmakuSourceAllowed(null, ["bilibili"])).toBe(true);
    expect(isDanmakuSourceAllowed("", ["bilibili"])).toBe(true);
    expect(isDanmakuSourceAllowed("migu", ["migu"])).toBe(true);
    expect(isDanmakuSourceAllowed("migu", ["qq"])).toBe(false);
  });

  it("二次元核心源识别兼容别名，且核心列表固定为 bilibili / bahamut / dandan", () => {
    expect([...DANMAKU_CORE_SOURCES]).toEqual(["bilibili", "bahamut", "dandan"]);
    for (const core of [
      "bilibili",
      "bilibili1",
      "bahamut",
      "gamer",
      "dandan",
      "dandanplay",
      " BILIBILI ",
    ]) {
      expect(isAnimeCoreDanmakuSource(core)).toBe(true);
    }
    for (const other of ["tencent", "qq", "iqiyi", "youku", "renren", "migu", "360", "", null]) {
      expect(isAnimeCoreDanmakuSource(other)).toBe(false);
    }
    expect(canonicalDanmakuSource("qiyi")).toBe("iqiyi");
    expect(canonicalDanmakuSource("mango")).toBe("imgo");
    expect(canonicalDanmakuSource("hanju")).toBe("hanjutv");
  });

  it("后台渠道目录覆盖 13 个常用渠道且标签均为中文", () => {
    expect(DANMAKU_CHANNEL_OPTIONS.map((item) => item.key)).toEqual([
      "bilibili",
      "bahamut",
      "dandan",
      "tencent",
      "iqiyi",
      "youku",
      "renren",
      "imgo",
      "migu",
      "360",
      "sohu",
      "leshi",
      "hanjutv",
    ]);
    expect(DANMAKU_CHANNEL_OPTIONS.every((item) => item.label.length > 0)).toBe(
      true,
    );
    expect(DANMAKU_CHANNEL_OPTIONS.find((item) => item.key === "migu")?.label).toBe(
      "咪咕视频",
    );
  });
});
