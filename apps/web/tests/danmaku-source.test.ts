import { describe, it, expect } from "vitest";
import {
  DANMAKU_SOURCE_LABELS,
  getDanmakuSourceBonus,
  getDanmakuSourceLabel,
  isPreferredDanmakuSource,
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
