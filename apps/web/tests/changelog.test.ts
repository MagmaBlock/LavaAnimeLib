import { describe, expect, it } from "vitest";
import {
  buildChangelogEntries,
  buildChangelogEntry,
  CHANGELOG_REPO_URL,
  filterChangelogEntries,
  groupChangelogByDate,
  limitChangelogBody,
  parseCommitMessage,
  type ChangelogBlock,
  type ChangelogEntry,
  type RawGithubCommit,
} from "../utils/changelog";

function rawCommit(
  message: string,
  overrides: Partial<RawGithubCommit> = {},
): RawGithubCommit {
  return {
    sha: "0123456789abcdef",
    html_url: "https://github.com/MagmaBlock/LavaAnimeLib/commit/0123456789abcdef",
    commit: {
      message,
      author: { name: "MagmaBlock", date: "2026-12-13T06:00:00.000Z" },
      committer: { name: "MagmaBlock", date: "2026-12-13T06:00:00.000Z" },
    },
    author: {
      login: "MagmaBlock",
      avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
      html_url: "https://github.com/MagmaBlock",
    },
    ...overrides,
  };
}

function entryFrom(message: string): ChangelogEntry {
  return buildChangelogEntry(rawCommit(message));
}

function listTexts(blocks: ChangelogBlock[]): string[] {
  return blocks.flatMap((block) =>
    block.type === "list" ? block.items.map((item) => item.text) : [],
  );
}

describe("parseCommitMessage - Conventional Commit", () => {
  it("识别 type / scope / 破坏性标识并剥离英文前缀", () => {
    const parsed = parseCommitMessage("feat(api)!: 破坏性调整接口返回 (#12)");
    expect(parsed.type).toBe("feat");
    expect(parsed.scope).toBe("api");
    expect(parsed.breaking).toBe(true);
    expect(parsed.title).toBe("破坏性调整接口返回");
    expect(parsed.prNumbers).toEqual([12]);
    expect(parsed.prNumber).toBe(12);
  });

  it("类型不区分大小写", () => {
    const parsed = parseCommitMessage("FIX(web): 修复抖动问题");
    expect(parsed.type).toBe("fix");
    expect(parsed.title).toBe("修复抖动问题");
  });

  it("未知类型前缀不误判，整行保留为标题", () => {
    const parsed = parseCommitMessage("hotfix: 临时修复");
    expect(parsed.type).toBeNull();
    expect(parsed.title).toBe("hotfix: 临时修复");
  });
});

describe("buildChangelogEntry - 标签与映射", () => {
  it("将提交类型映射为中文标签与筛选分组", () => {
    const fix = entryFrom("fix(web): 修复手机端字幕工具栏 (#49)");
    expect(fix.category).toBe("fix");
    expect(fix.categoryLabel).toBe("问题修复");
    expect(fix.scopeLabel).toBe("网页端");
    expect(fix.title).toBe("修复手机端字幕工具栏");
    expect(fix.prUrl).toBe(
      "https://github.com/MagmaBlock/LavaAnimeLib/pull/49",
    );

    const feat = entryFrom("feat(anime): 播放前编码探测 (#46)");
    expect(feat.category).toBe("feature");
    expect(feat.categoryLabel).toBe("新功能");
    expect(feat.scopeLabel).toBe("番剧 / 播放");

    const perf = entryFrom("perf(db): 加速查询");
    expect(perf.category).toBe("optimization");
    expect(perf.categoryLabel).toBe("性能优化");
    expect(perf.scopeLabel).toBe("数据");
  });

  it("无法映射的 scope 不暴露英文缩写", () => {
    const entry = entryFrom("chore(foobar): 清理脚本");
    expect(entry.scope).toBe("foobar");
    expect(entry.scopeLabel).toBeNull();
    expect(entry.categoryLabel).toBe("维护更新");
  });

  it("普通单行提交优雅兜底，无多余标签", () => {
    const entry = entryFrom("Update dependency versions");
    expect(entry.type).toBeNull();
    expect(entry.title).toBe("Update dependency versions");
    expect(entry.category).toBe("optimization");
    expect(entry.categoryLabel).toBe("更新");
    expect(entry.scope).toBeNull();
    expect(entry.scopeLabel).toBeNull();
    expect(entry.prNumber).toBeNull();
    expect(entry.prUrl).toBeNull();
    expect(entry.body).toEqual([]);
  });

  it("提取标题末尾多个 PR 编号，取最后一个作为主链接", () => {
    const entry = entryFrom("feat(web): 字幕播放链路全面打磨 (#33) (#48)");
    expect(entry.prNumbers).toEqual([33, 48]);
    expect(entry.prNumber).toBe(48);
    expect(entry.prUrl).toBe(
      "https://github.com/MagmaBlock/LavaAnimeLib/pull/48",
    );
    expect(entry.title).toBe("字幕播放链路全面打磨");
  });

  it("缺少 avatar / author 时回退到提交者姓名", () => {
    const entry = buildChangelogEntry(
      rawCommit("fix: x", {
        author: null,
        commit: {
          message: "fix: x",
          author: { name: "Alice", date: "2026-12-01T00:00:00.000Z" },
          committer: null,
        },
      }),
    );
    expect(entry.authorName).toBe("Alice");
    expect(entry.authorAvatarUrl).toBeNull();
    expect(entry.date).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("parseCommitMessage - PR squash 正文", () => {
  const squash = `fix(web): 修复手机端字幕工具栏、全屏面板与集数偏移匹配 (#49)

- 非全屏隐藏播放器字幕按钮，360/375 工具栏零溢出
- 播放器字幕面板改挂 player 根节点
- 按 episode_start 双向换算绝对/季内集号
- 轨道尾缀语言优先，识别简繁
- 字幕直链预取与在途去重
- 补齐字幕匹配与语言分类单测`;

  it("把多行要点解析为结构化列表，不再压成大段文字", () => {
    const parsed = parseCommitMessage(squash);
    expect(parsed.title).toBe("修复手机端字幕工具栏、全屏面板与集数偏移匹配");
    expect(parsed.body).toHaveLength(1);
    const block = parsed.body[0];
    expect(block.type).toBe("list");
    if (block.type === "list") {
      expect(block.ordered).toBe(false);
      expect(block.items).toHaveLength(6);
      expect(block.items[0].text).toContain("非全屏隐藏播放器字幕按钮");
    }
  });

  it("支持 - / * / • / 数字 序号的要点标记", () => {
    const parsed = parseCommitMessage(
      ["feat: 标题", "", "- 短横", "* 星号", "• 圆点", "1. 第一", "2. 第二"].join(
        "\n",
      ),
    );
    const lists = parsed.body.filter(
      (block): block is Extract<ChangelogBlock, { type: "list" }> =>
        block.type === "list",
    );
    const texts = listTexts(parsed.body);
    expect(texts).toEqual(["短横", "星号", "圆点", "第一", "第二"]);
    // 有序与无序之间会断开成两个列表
    expect(lists).toHaveLength(2);
    expect(lists[0].ordered).toBe(false);
    expect(lists[1].ordered).toBe(true);
  });

  it("清理 Git trailer 与 Issue 引用行", () => {
    const parsed = parseCommitMessage(
      [
        "feat(user): 邮箱验证码登录",
        "",
        "- 新增验证码登录",
        "",
        "Fixes #14",
        "Co-authored-by: Someone <someone@example.com>",
        "Signed-off-by: Bot <bot@example.com>",
      ].join("\n"),
    );
    const texts = listTexts(parsed.body);
    expect(texts).toEqual(["新增验证码登录"]);
    const allText = parsed.body
      .map((block) => (block.type === "list" ? "" : block.text))
      .join(" ");
    expect(allText).not.toContain("Co-authored-by");
    expect(allText).not.toContain("Fixes #14");
  });

  it("硬换行续行并入上一段（中文直接相连）", () => {
    const parsed = parseCommitMessage(
      [
        "fix(web): 标题",
        "",
        "卡片内的按钮、集数格、",
        "标签、线路条仍停在旧颜色。",
      ].join("\n"),
    );
    expect(parsed.body).toHaveLength(1);
    expect(parsed.body[0]).toEqual({
      type: "paragraph",
      text: "卡片内的按钮、集数格、标签、线路条仍停在旧颜色。",
    });
  });

  it("硬换行续行并入上一条要点（英文补空格）", () => {
    const parsed = parseCommitMessage(
      ["fix: 标题", "", "- fix the duplicate badge", "  rendering bug"].join(
        "\n",
      ),
    );
    expect(listTexts(parsed.body)).toEqual([
      "fix the duplicate badge rendering bug",
    ]);
  });

  it("嵌套的提交标题升为小标题，重复主标题的小标题被去掉", () => {
    const parsed = parseCommitMessage(
      [
        "feat(anime): 播放前编码探测 (#46)",
        "",
        "* feat(anime): 播放前编码探测",
        "",
        "- 第一项",
        "- 第二项",
        "",
        "* feat(probe): 补全后台管理",
        "",
        "后台概览说明。",
      ].join("\n"),
    );
    expect(parsed.title).toBe("播放前编码探测");
    const types = parsed.body.map((block) => block.type);
    expect(types).toEqual(["list", "heading", "paragraph"]);
    const heading = parsed.body[1];
    expect(heading.type === "heading" && heading.text).toBe("补全后台管理");
  });

  it("边界：空提交信息给出兜底标题", () => {
    const parsed = parseCommitMessage("");
    expect(parsed.title).toBe("（无提交说明）");
    expect(parsed.type).toBeNull();
    expect(parsed.body).toEqual([]);
    expect(parsed.prNumber).toBeNull();
  });
});

describe("buildChangelogEntries - 合并提交与排序", () => {
  it("过滤掉合并提交，仅保留真实改动", () => {
    const raws = [
      rawCommit(
        "Merge pull request #45 from MagmaBlock/MagmaBlock/fix-admin-sidebar-scroll\n\nfix(admin): 修复侧边栏滚轮",
        { sha: "aaaaaaa1" },
      ),
      rawCommit(
        "Merge remote-tracking branch 'origin/main' into feature",
        { sha: "bbbbbbb2" },
      ),
      rawCommit("fix(admin): 修复侧边栏滚轮", { sha: "ccccccc3" }),
    ];
    const entries = buildChangelogEntries(raws);
    expect(entries).toHaveLength(1);
    expect(entries[0].sha).toBe("ccccccc3");
    expect(entries[0].isMerge).toBe(false);
  });

  it("按提交时间倒序排列", () => {
    const older = rawCommit("fix: 旧提交", {
      sha: "old0001",
      commit: {
        message: "fix: 旧提交",
        author: { name: "A", date: "2026-12-01T00:00:00.000Z" },
        committer: { name: "A", date: "2026-12-01T00:00:00.000Z" },
      },
    });
    const newer = rawCommit("feat: 新提交", {
      sha: "new0002",
      commit: {
        message: "feat: 新提交",
        author: { name: "A", date: "2026-12-12T00:00:00.000Z" },
        committer: { name: "A", date: "2026-12-12T00:00:00.000Z" },
      },
    });
    const entries = buildChangelogEntries([older, newer]);
    expect(entries.map((entry) => entry.sha)).toEqual(["new0002", "old0001"]);
  });

  it("使用自定义仓库生成链接", () => {
    const entry = buildChangelogEntry(
      rawCommit("fix(web): 标题 (#7)", { html_url: null }),
      "Owner/Repo",
    );
    expect(entry.prUrl).toBe("https://github.com/Owner/Repo/pull/7");
    expect(entry.commitUrl).toBe(
      "https://github.com/Owner/Repo/commit/0123456789abcdef",
    );
  });

  it("默认仓库地址为统一仓库", () => {
    expect(CHANGELOG_REPO_URL).toBe(
      "https://github.com/MagmaBlock/LavaAnimeLib",
    );
  });
});

describe("filterChangelogEntries - 筛选", () => {
  const entries = [
    entryFrom("feat(web): 新功能"),
    entryFrom("fix(web): 修复"),
    entryFrom("perf(server): 性能"),
    entryFrom("chore: 维护"),
  ];

  it("各筛选项返回对应分组", () => {
    expect(filterChangelogEntries(entries, "all")).toHaveLength(4);
    expect(
      filterChangelogEntries(entries, "feature").map((e) => e.categoryLabel),
    ).toEqual(["新功能"]);
    expect(
      filterChangelogEntries(entries, "fix").map((e) => e.categoryLabel),
    ).toEqual(["问题修复"]);
    expect(
      filterChangelogEntries(entries, "optimization").map((e) => e.title),
    ).toEqual(["性能", "维护"]);
  });
});

describe("limitChangelogBody - 折叠", () => {
  const list = (count: number): ChangelogBlock => ({
    type: "list",
    ordered: false,
    items: Array.from({ length: count }, (_, i) => ({
      text: `要点 ${i + 1}`,
      depth: 0,
    })),
  });

  it("要点不超过阈值时不折叠", () => {
    const preview = limitChangelogBody([list(3)], 3);
    expect(preview.hiddenUnits).toBe(0);
    expect(preview.totalUnits).toBe(3);
    expect(preview.shownUnits).toBe(3);
  });

  it("超过阈值时保留前 N 条并报告剩余数量", () => {
    const preview = limitChangelogBody([list(6)], 3);
    expect(preview.totalUnits).toBe(6);
    expect(preview.shownUnits).toBe(3);
    expect(preview.hiddenUnits).toBe(3);
    const texts = listTexts(preview.blocks);
    expect(texts).toEqual(["要点 1", "要点 2", "要点 3"]);
  });

  it("段落也计入折叠单位，尾部悬空小标题会被移除", () => {
    const blocks: ChangelogBlock[] = [
      list(2),
      { type: "heading", text: "另一组" },
    ];
    const preview = limitChangelogBody(blocks, 2);
    expect(preview.totalUnits).toBe(2);
    expect(preview.hiddenUnits).toBe(0);
    expect(preview.blocks.map((b) => b.type)).toEqual(["list"]);
  });

  it("跨多个列表累计折叠单位", () => {
    const blocks: ChangelogBlock[] = [
      list(2),
      { type: "paragraph", text: "说明段落" },
      { type: "list", ordered: false, items: [{ text: "尾项", depth: 0 }] },
    ];
    const preview = limitChangelogBody(blocks, 3);
    expect(preview.totalUnits).toBe(4);
    expect(preview.shownUnits).toBe(3);
    expect(preview.hiddenUnits).toBe(1);
    expect(preview.blocks.map((b) => b.type)).toEqual(["list", "paragraph"]);
  });

  it("嵌套真实历史提交：7 条要点 + 小标题 + 段落折叠为前 3 条", () => {
    const entry = entryFrom(
      [
        "feat(anime): 播放前编码探测与浏览器兼容提示 (#30) (#46)",
        "",
        "* feat(anime): 播放前编码探测与浏览器兼容提示",
        "",
        "- 一",
        "- 二",
        "- 三",
        "- 四",
        "- 五",
        "- 六",
        "- 七",
        "",
        "* feat(probe): 补全后台管理",
        "",
        "后台概览说明。",
      ].join("\n"),
    );
    const preview = limitChangelogBody(entry.body, 3);
    expect(preview.totalUnits).toBe(8);
    expect(preview.shownUnits).toBe(3);
    expect(preview.hiddenUnits).toBe(5);
  });
});

describe("groupChangelogByDate - 日期分组", () => {
  const now = new Date(2026, 11, 13, 12, 0, 0);

  function entryWithDate(date: Date): ChangelogEntry {
    return buildChangelogEntry(
      rawCommit("fix: x", {
        sha: date.getTime().toString(),
        commit: {
          message: "fix: x",
          author: { name: "A", date: date.toISOString() },
          committer: { name: "A", date: date.toISOString() },
        },
      }),
    );
  }

  it("今天 / 昨天 / 具体日期 / 跨年标签", () => {
    const groups = groupChangelogByDate(
      [
        entryWithDate(new Date(2026, 11, 13, 9, 0, 0)),
        entryWithDate(new Date(2026, 11, 12, 9, 0, 0)),
        entryWithDate(new Date(2026, 11, 1, 9, 0, 0)),
        entryWithDate(new Date(2025, 0, 5, 9, 0, 0)),
      ],
      now,
    );
    expect(groups.map((group) => group.label)).toEqual([
      "今天",
      "昨天",
      "12 月 1 日",
      "2025 年 1 月 5 日",
    ]);
  });

  it("同一自然日的条目归入同一组", () => {
    const groups = groupChangelogByDate(
      [
        entryWithDate(new Date(2026, 11, 13, 8, 0, 0)),
        entryWithDate(new Date(2026, 11, 13, 20, 0, 0)),
      ],
      now,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].entries).toHaveLength(2);
  });

  it("无法解析日期的条目归入「较早」", () => {
    const entry = buildChangelogEntry(
      rawCommit("fix: x", {
        commit: { message: "fix: x", author: null, committer: null },
      }),
    );
    const groups = groupChangelogByDate([entry], now);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("较早");
    expect(groups[0].key).toBe("unknown");
  });

  it("空列表返回空分组", () => {
    expect(groupChangelogByDate([], now)).toEqual([]);
  });
});
