import { describe, expect, it } from "vitest";
import {
  buildVoteBannerMetaLabel,
  buildVoteOptionMetaLine,
  formatVoteAirDateShort,
  isVotePreviewQuery,
  maxVoteCount,
  resolveVoteBarWidth,
  shouldShowVotePlannedCutoff,
} from "../utils/vote-page";

describe("投票名片入口文案与预览参数", () => {
  it("未投票、已投票、已截止三种状态都不出现参与人数", () => {
    expect(
      buildVoteBannerMetaLabel({
        phase: "open",
        userVotedCount: 0,
        optionCount: 12,
        maxVotes: 10,
      })
    ).toBe("12 部候选 · 最多选 10 部");
    expect(
      buildVoteBannerMetaLabel({
        phase: "open",
        userVotedCount: 3,
        optionCount: 12,
        maxVotes: 10,
      })
    ).toBe("已投 3 部 · 截止前可修改");
    expect(
      buildVoteBannerMetaLabel({
        phase: "closed",
        userVotedCount: 3,
        optionCount: 12,
        maxVotes: 10,
      })
    ).toBe("投票已截止 · 查看排行");
    const labels = ["open", "closed"].map((phase) =>
      buildVoteBannerMetaLabel({
        phase: phase as "open" | "closed",
        userVotedCount: 2,
        optionCount: 12,
        maxVotes: 10,
      })
    );
    for (const label of labels) {
      expect(label).not.toContain("人参与");
      expect(label).not.toContain("人已参与");
    }
  });

  it("preview 仅接受 1 或 true（含数组 query）", () => {
    expect(isVotePreviewQuery("1")).toBe(true);
    expect(isVotePreviewQuery("true")).toBe(true);
    expect(isVotePreviewQuery(["1"])).toBe(true);
    expect(isVotePreviewQuery("0")).toBe(false);
    expect(isVotePreviewQuery("false")).toBe(false);
    expect(isVotePreviewQuery(undefined)).toBe(false);
    expect(isVotePreviewQuery(null)).toBe(false);
  });
});

describe("投票卡片单行元信息", () => {
  it("按「开播日期 · 平台 · 题材 / 题材」输出，并过滤年份/平台/地区噪音", () => {
    const line = buildVoteOptionMetaLine({
      airDate: "2027-01-09",
      platform: "TV",
      tags: ["2027年1月", "TV", "日本", "奇幻", "治愈", "漫改"],
    });
    expect(line).toBe("01-09 · TV · 奇幻 / 治愈");
    expect(line).not.toContain("2027年1月");
    expect(line).not.toContain("日本");
  });

  it("元信息不包含票数，票数只由票数分布行展示", () => {
    const line = buildVoteOptionMetaLine({
      airDate: "2027-04-01",
      platform: "WEB",
      tags: ["2027年4月", "战斗"],
    });
    expect(line).toBe("04-01 · WEB · 战斗");
    expect(line).not.toMatch(/\d+\s*票/);
  });

  it("缺少日期、平台或题材时保持单行整洁", () => {
    expect(formatVoteAirDateShort(null)).toBe("开播待定");
    expect(formatVoteAirDateShort("2027-01-09")).toBe("01-09");
    expect(buildVoteOptionMetaLine({ airDate: "2027-01-09" })).toBe("01-09");
    expect(buildVoteOptionMetaLine({ platform: "TV" })).toBe(
      "开播待定 · TV"
    );
    expect(
      buildVoteOptionMetaLine({ tags: ["2027年1月", "日本"] })
    ).toBe("开播待定");
  });
});

describe("票数分布进度条与参考线", () => {
  it("进度条按票数 / 全次期最高票数线性缩放，最高票为 100%", () => {
    expect(resolveVoteBarWidth(68, 68)).toBe("100%");
    expect(resolveVoteBarWidth(34, 68)).toBe("50%");
    expect(resolveVoteBarWidth(2, 68)).toBe("2.9%");
    // 非 0 票保底 2% 可见宽度，避免极小票数完全看不见
    expect(resolveVoteBarWidth(1, 68)).toBe("2%");
    // 超出最高值或异常值时安全夹紧
    expect(resolveVoteBarWidth(80, 68)).toBe("100%");
  });

  it("全为 0 票或票数缺失时轨道干净置空且不产生 NaN", () => {
    expect(resolveVoteBarWidth(0, 0)).toBe("0%");
    expect(resolveVoteBarWidth(0, 68)).toBe("0%");
    expect(resolveVoteBarWidth(null, 68)).toBe("0%");
    expect(resolveVoteBarWidth(undefined, undefined)).toBe("0%");
    expect(resolveVoteBarWidth(Number.NaN, 68)).toBe("0%");
    expect(resolveVoteBarWidth(10, Number.NaN)).toBe("0%");
    expect(resolveVoteBarWidth(10, -5)).toBe("0%");
    for (const width of [
      resolveVoteBarWidth(0, 0),
      resolveVoteBarWidth(Number.NaN, Number.NaN),
    ]) {
      expect(width).not.toContain("NaN");
    }
  });

  it("maxVoteCount 取全部候选最高票，忽略 null / 0 / 异常值", () => {
    expect(
      maxVoteCount([
        { voteCount: 5 },
        { voteCount: 68 },
        { voteCount: null },
        { voteCount: 12 },
      ])
    ).toBe(68);
    expect(maxVoteCount([{ voteCount: 0 }, { voteCount: null }])).toBe(0);
    expect(maxVoteCount([])).toBe(0);
    expect(maxVoteCount([{ voteCount: Number.NaN }, { voteCount: 3 }])).toBe(3);
  });

  it("前 N 名参考线仅在无筛选、按票数排序、plannedCount 有效且下方仍有候选时插入", () => {
    const base = {
      plannedCount: 30,
      optionCount: 36,
      filterActive: false,
      rankedByVotes: true,
    };
    expect(shouldShowVotePlannedCutoff(base)).toBe(true);
    // 按开播日期排序时不插入
    expect(shouldShowVotePlannedCutoff({ ...base, rankedByVotes: false })).toBe(
      false
    );
    // 搜索 / 标签 / 只看已选任一筛选生效时不插入
    expect(shouldShowVotePlannedCutoff({ ...base, filterActive: true })).toBe(
      false
    );
    // 候选数刚好等于或少于 plannedCount 时无需参考线
    expect(shouldShowVotePlannedCutoff({ ...base, optionCount: 30 })).toBe(false);
    expect(shouldShowVotePlannedCutoff({ ...base, optionCount: 12 })).toBe(false);
    // plannedCount 缺失或非法
    expect(shouldShowVotePlannedCutoff({ ...base, plannedCount: null })).toBe(
      false
    );
    expect(shouldShowVotePlannedCutoff({ ...base, plannedCount: 0 })).toBe(false);
    expect(shouldShowVotePlannedCutoff({ ...base, plannedCount: -1 })).toBe(false);
    expect(shouldShowVotePlannedCutoff({ ...base, plannedCount: 30.5 })).toBe(
      false
    );
  });
});
