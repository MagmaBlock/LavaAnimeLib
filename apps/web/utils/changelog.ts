// 更新日志的纯解析逻辑：把 GitHub 提交信息解析成「普通用户可读」的结构。
// 所有函数均为纯函数，便于单元测试；页面组件只负责取数与渲染。

export const CHANGELOG_REPO = "MagmaBlock/LavaAnimeLib";
export const CHANGELOG_REPO_URL = `https://github.com/${CHANGELOG_REPO}`;

export type ChangelogCategory = "feature" | "fix" | "optimization";
export type ChangelogFilterKey = "all" | ChangelogCategory;

/** 一个结构化正文要点。depth 用于表达嵌套层级（0 为顶层）。 */
export interface ChangelogListItem {
  text: string;
  depth: number;
}

/** 结构化正文分块：标题 / 段落 / 要点列表。 */
export type ChangelogBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: ChangelogListItem[] };

/** GitHub /commits 接口返回的原始提交（仅声明用到的字段）。 */
export interface RawGithubCommit {
  sha: string;
  html_url?: string | null;
  commit: {
    message: string;
    author?: { name?: string | null; date?: string | null } | null;
    committer?: { name?: string | null; date?: string | null } | null;
  };
  author?: {
    login?: string | null;
    avatar_url?: string | null;
    html_url?: string | null;
  } | null;
}

export interface ChangelogEntry {
  sha: string;
  shortSha: string;
  commitUrl: string;
  prNumbers: number[];
  prNumber: number | null;
  prUrl: string | null;
  /** 剥离 Conventional 前缀与 PR 编号后的可读标题。 */
  title: string;
  /** 原始首行（含前缀），用于兜底与调试。 */
  rawTitle: string;
  type: string | null;
  category: ChangelogCategory;
  categoryLabel: string;
  scope: string | null;
  scopeLabel: string | null;
  breaking: boolean;
  body: ChangelogBlock[];
  authorName: string;
  authorLogin: string | null;
  authorAvatarUrl: string | null;
  authorUrl: string | null;
  /** ISO 时间字符串。 */
  date: string;
  isMerge: boolean;
}

export interface ChangelogDateGroup {
  key: string;
  label: string;
  entries: ChangelogEntry[];
}

export interface ChangelogBodyPreview {
  blocks: ChangelogBlock[];
  shownUnits: number;
  totalUnits: number;
  hiddenUnits: number;
}

const CONVENTIONAL_TYPES = [
  "feat",
  "fix",
  "perf",
  "refactor",
  "style",
  "docs",
  "chore",
  "test",
  "ci",
  "build",
  "revert",
] as const;

const CONVENTIONAL_TYPE_SET = new Set<string>(CONVENTIONAL_TYPES);

const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/;

interface CategoryMeta {
  category: ChangelogCategory;
  label: string;
}

// 提交类型 → 用户可读标签与筛选分组。
const TYPE_META: Record<string, CategoryMeta> = {
  feat: { category: "feature", label: "新功能" },
  fix: { category: "fix", label: "问题修复" },
  perf: { category: "optimization", label: "性能优化" },
  refactor: { category: "optimization", label: "体验优化" },
  style: { category: "optimization", label: "界面优化" },
  docs: { category: "optimization", label: "文档更新" },
  chore: { category: "optimization", label: "维护更新" },
  test: { category: "optimization", label: "测试完善" },
  ci: { category: "optimization", label: "构建维护" },
  build: { category: "optimization", label: "构建维护" },
  revert: { category: "optimization", label: "回滚" },
};

const FALLBACK_META: CategoryMeta = { category: "optimization", label: "更新" };

// 技术 scope → 中文模块名，避免在界面上生硬暴露英文缩写。无法映射时隐藏。
const SCOPE_LABELS: Record<string, string> = {
  web: "网页端",
  frontend: "网页端",
  ui: "界面",
  server: "服务端",
  backend: "服务端",
  api: "接口",
  anime: "番剧 / 播放",
  player: "播放器",
  subtitle: "字幕",
  probe: "编码探测",
  admin: "后台",
  mail: "邮件",
  email: "邮件",
  auth: "账号",
  user: "用户",
  search: "搜索",
  index: "索引",
  home: "首页",
  bangumi: "番剧资料",
  wiki: "番剧资料",
  db: "数据",
  database: "数据",
  sync: "同步",
  settings: "设置",
  pwa: "离线 / PWA",
  image: "图片",
  file: "文件",
  upload: "上传",
};

export const CHANGELOG_FILTERS: { key: ChangelogFilterKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "feature", label: "新功能" },
  { key: "fix", label: "问题修复" },
  { key: "optimization", label: "优化与维护" },
];

const PR_TRAILING_RE = /\s*\(#(\d+)\)\s*$/;
const MERGE_PR_RE = /^Merge pull request #(\d+) from /i;
const MERGE_BRANCH_RE = /^Merge (?:remote-tracking )?branch /i;
const BULLET_RE = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
const MD_HEADING_RE = /^#{1,6}\s+(.*)$/;
const GIT_TRAILER_RE =
  /^(Co-authored-by|Signed-off-by|Reviewed-by|Acked-by|Tested-by|Reported-by|Suggested-by|Requested-by|Cc|See-also|Fixes|Closes|Resolves|Refs)\s*:/i;
const ISSUE_REF_RE = /^(?:Fixes|Closes|Resolves|Refs|See)\s+#\d+/i;

export function normalizeInlineText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function isIgnoredLine(line: string): boolean {
  return GIT_TRAILER_RE.test(line) || ISSUE_REF_RE.test(line);
}

/**
 * 硬换行的续行拼接：中文直接相连，英文单词之间补一个空格。
 */
function joinWrapped(previous: string, next: string): string {
  if (!previous) return next;
  if (!next) return previous;
  const needSpace =
    /[A-Za-z0-9)\]]$/.test(previous) && /^[A-Za-z0-9([]/.test(next);
  return needSpace ? `${previous} ${next}` : `${previous}${next}`;
}

function parseConventionalLine(
  line: string,
): { type: string; scope: string | null; breaking: boolean; subject: string } | null {
  const match = line.match(CONVENTIONAL_RE);
  if (!match) return null;
  const type = match[1].toLowerCase();
  if (!CONVENTIONAL_TYPE_SET.has(type)) return null;
  const subject = normalizeInlineText(match[4] ?? "");
  if (!subject) return null;
  const scope = match[2] ? normalizeInlineText(match[2]) : null;
  return { type, scope, breaking: match[3] === "!", subject };
}

function stripTrailingPrRefs(text: string): { text: string; prNumbers: number[] } {
  const prNumbers: number[] = [];
  let working = text.trim();
  let match = working.match(PR_TRAILING_RE);
  while (match) {
    prNumbers.unshift(Number(match[1]));
    working = working.slice(0, working.length - match[0].length).trimEnd();
    match = working.match(PR_TRAILING_RE);
  }
  return { text: working, prNumbers };
}

function parseBulletLine(
  line: string,
): { depth: number; ordered: boolean; text: string } | null {
  const match = line.match(BULLET_RE);
  if (!match) return null;
  const text = match[3].trim();
  if (!text) return null;
  const indent = match[1].replace(/\t/g, "  ").length;
  return {
    depth: Math.min(3, Math.floor(indent / 2)),
    ordered: /\d/.test(match[2]),
    text,
  };
}

/**
 * 将正文行解析为结构化分块：
 * - 空行分段；Git trailer / issue 引用行丢弃；
 * - `- ` / `* ` / `• ` / `1. ` 等解析为要点，缩进表达嵌套；
 * - 形如 `feat(x): ...` 的嵌套提交标题升为小标题；
 * - 无空行分隔的续行并入上一段或上一条要点。
 */
function parseBody(lines: string[]): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = [];
  let paragraph: string | null = null;
  let list: { ordered: boolean; items: ChangelogListItem[] } | null = null;
  let lastItem: ChangelogListItem | null = null;

  const flushParagraph = () => {
    if (paragraph !== null) {
      const text = normalizeInlineText(paragraph);
      if (text) blocks.push({ type: "paragraph", text });
      paragraph = null;
    }
  };
  const flushList = () => {
    if (list) {
      if (list.items.length) {
        blocks.push({
          type: "list",
          ordered: list.ordered,
          items: list.items.slice(),
        });
      }
      list = null;
      lastItem = null;
    }
  };
  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    if (isIgnoredLine(trimmed)) {
      flush();
      continue;
    }

    const mdHeading = trimmed.match(MD_HEADING_RE);
    if (mdHeading) {
      flush();
      const text = normalizeInlineText(mdHeading[1]);
      if (text) blocks.push({ type: "heading", text });
      continue;
    }

    const bullet = parseBulletLine(rawLine);
    if (bullet) {
      const nested = parseConventionalLine(bullet.text);
      if (nested) {
        flush();
        blocks.push({ type: "heading", text: nested.subject });
        continue;
      }
      flushParagraph();
      if (!list || list.ordered !== bullet.ordered) {
        flushList();
        list = { ordered: bullet.ordered, items: [] };
      }
      lastItem = { text: normalizeInlineText(bullet.text), depth: bullet.depth };
      list.items.push(lastItem);
      continue;
    }

    // 非要点行：优先并入当前要点 / 段落（硬换行续行）。
    if (list && lastItem) {
      lastItem.text = normalizeInlineText(joinWrapped(lastItem.text, trimmed));
      continue;
    }
    if (paragraph !== null) {
      paragraph = joinWrapped(paragraph, trimmed);
      continue;
    }

    // 全新顶层段落：若本身是提交标题则升为小标题。
    const standalone = parseConventionalLine(trimmed);
    if (standalone) {
      blocks.push({ type: "heading", text: standalone.subject });
      continue;
    }
    paragraph = trimmed;
  }

  flush();
  return blocks;
}

interface ParsedCommitMessage {
  title: string;
  rawTitle: string;
  type: string | null;
  scope: string | null;
  breaking: boolean;
  prNumbers: number[];
  prNumber: number | null;
  body: ChangelogBlock[];
  isMerge: boolean;
}

export function parseCommitMessage(message: string): ParsedCommitMessage {
  const lines = (message ?? "").replace(/\r\n?/g, "\n").split("\n");

  let start = 0;
  while (start < lines.length && !lines[start].trim()) start += 1;
  const firstLine = (lines[start] ?? "").trim();

  const mergePr = firstLine.match(MERGE_PR_RE);
  const isMerge = Boolean(mergePr) || MERGE_BRANCH_RE.test(firstLine);

  let contentLine = firstLine;
  let bodyStart = start + 1;
  const prNumbers: number[] = [];

  if (mergePr) {
    // GitHub 合并提交把 PR 标题放在正文首行，用它作为可读标题。
    let titleIndex = start + 1;
    while (titleIndex < lines.length && !lines[titleIndex].trim()) titleIndex += 1;
    if (titleIndex < lines.length) {
      contentLine = lines[titleIndex].trim();
      bodyStart = titleIndex + 1;
    }
    prNumbers.push(Number(mergePr[1]));
  }

  const { text: withoutPr, prNumbers: trailingPr } =
    stripTrailingPrRefs(contentLine);
  for (const num of trailingPr) {
    if (!prNumbers.includes(num)) prNumbers.push(num);
  }

  const conventional = parseConventionalLine(withoutPr);
  const rawTitle = contentLine;
  const title =
    (conventional ? conventional.subject : withoutPr).trim() ||
    rawTitle ||
    "（无提交说明）";

  const body = parseBody(lines.slice(bodyStart)).filter(
    (block) =>
      !(block.type === "heading" && block.text === title),
  );

  return {
    title,
    rawTitle,
    type: conventional?.type ?? null,
    scope: conventional?.scope ?? null,
    breaking: conventional?.breaking ?? false,
    prNumbers,
    prNumber: prNumbers.length ? prNumbers[prNumbers.length - 1] : null,
    body,
    isMerge,
  };
}

function metaForType(type: string | null): CategoryMeta {
  if (!type) return FALLBACK_META;
  return TYPE_META[type] ?? FALLBACK_META;
}

export function buildChangelogEntry(
  raw: RawGithubCommit,
  repo: string = CHANGELOG_REPO,
): ChangelogEntry {
  const parsed = parseCommitMessage(raw.commit?.message ?? "");
  const meta = metaForType(parsed.type);
  const shortSha = (raw.sha ?? "").slice(0, 7);
  const commitUrl =
    raw.html_url || `https://github.com/${repo}/commit/${raw.sha}`;
  const prUrl =
    parsed.prNumber !== null
      ? `https://github.com/${repo}/pull/${parsed.prNumber}`
      : null;

  const authorAvatarUrl = raw.author?.avatar_url || null;
  const authorLogin = raw.author?.login || null;
  const authorName =
    authorLogin || raw.commit?.author?.name || raw.commit?.committer?.name || "未知作者";
  const authorUrl = raw.author?.html_url || null;

  const date =
    raw.commit?.committer?.date || raw.commit?.author?.date || "";

  return {
    sha: raw.sha,
    shortSha,
    commitUrl,
    prNumbers: parsed.prNumbers,
    prNumber: parsed.prNumber,
    prUrl,
    title: parsed.title,
    rawTitle: parsed.rawTitle,
    type: parsed.type,
    category: meta.category,
    categoryLabel: meta.label,
    scope: parsed.scope,
    scopeLabel: parsed.scope ? SCOPE_LABELS[parsed.scope.toLowerCase()] ?? null : null,
    breaking: parsed.breaking,
    body: parsed.body,
    authorName,
    authorLogin,
    authorAvatarUrl,
    authorUrl,
    date,
    isMerge: parsed.isMerge,
  };
}

/**
 * 批量构建并清洗提交列表：过滤合并提交（对普通用户是噪音），按时间倒序。
 */
export function buildChangelogEntries(
  raws: RawGithubCommit[],
  repo: string = CHANGELOG_REPO,
): ChangelogEntry[] {
  return raws
    .map((raw) => buildChangelogEntry(raw, repo))
    .filter((entry) => !entry.isMerge)
    .sort((a, b) => timeOf(b.date) - timeOf(a.date));
}

function timeOf(date: string): number {
  const time = new Date(date).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export function filterChangelogEntries(
  entries: ChangelogEntry[],
  filter: ChangelogFilterKey,
): ChangelogEntry[] {
  if (filter === "all") return entries;
  return entries.filter((entry) => entry.category === filter);
}

function countUnits(blocks: ChangelogBlock[]): number {
  let units = 0;
  for (const block of blocks) {
    if (block.type === "list") units += block.items.length;
    else if (block.type === "paragraph") units += 1;
  }
  return units;
}

/**
 * 折叠正文：默认只展示前 maxUnits 个「要点/段落」，返回预览分块与总数。
 * 小标题不单独计数；被截断的列表会保留前若干条。
 */
export function limitChangelogBody(
  blocks: ChangelogBlock[],
  maxUnits = 3,
): ChangelogBodyPreview {
  const totalUnits = countUnits(blocks);
  const limit = Math.max(0, maxUnits);
  const preview: ChangelogBlock[] = [];
  let shownUnits = 0;

  for (const block of blocks) {
    if (shownUnits >= limit) break;
    if (block.type === "heading") {
      preview.push(block);
      continue;
    }
    if (block.type === "paragraph") {
      preview.push(block);
      shownUnits += 1;
      continue;
    }
    const remaining = limit - shownUnits;
    const items = block.items.slice(0, remaining);
    if (items.length) preview.push({ ...block, items });
    shownUnits += items.length;
    if (items.length < block.items.length) break;
  }

  // 去掉被截断后悬空的尾部小标题。
  while (preview.length && preview[preview.length - 1].type === "heading") {
    preview.pop();
  }

  return {
    blocks: preview,
    shownUnits,
    totalUnits,
    hiddenUnits: Math.max(0, totalUnits - shownUnits),
  };
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function dateLabel(date: Date, now: Date): string {
  const sameYear = date.getFullYear() === now.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return sameYear ? `${month} 月 ${day} 日` : `${date.getFullYear()} 年 ${month} 月 ${day} 日`;
}

/**
 * 按自然日分组，标签：今天 / 昨天 / M 月 D 日（跨年补年份）。
 * 组内与组间均按时间倒序；无法解析日期的条目归入「较早」。
 */
export function groupChangelogByDate(
  entries: ChangelogEntry[],
  now: Date = new Date(),
): ChangelogDateGroup[] {
  const todayKey = dateKey(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = dateKey(yesterday);

  const groups = new Map<string, ChangelogDateGroup>();
  for (const entry of entries) {
    const parsed = new Date(entry.date);
    let key: string;
    let label: string;
    if (Number.isNaN(parsed.getTime())) {
      key = "unknown";
      label = "较早";
    } else {
      key = dateKey(parsed);
      if (key === todayKey) label = "今天";
      else if (key === yesterdayKey) label = "昨天";
      else label = dateLabel(parsed, now);
    }
    const existing = groups.get(key);
    if (existing) {
      existing.entries.push(entry);
    } else {
      groups.set(key, { key, label, entries: [entry] });
    }
  }

  return Array.from(groups.values()).sort((a, b) => {
    const aTime = a.entries.length ? timeOf(a.entries[0].date) : 0;
    const bTime = b.entries.length ? timeOf(b.entries[0].date) : 0;
    return bTime - aTime;
  });
}
