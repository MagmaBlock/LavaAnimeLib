import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * 中宽（430–1023px）布局回归守卫：
 * 这些页面在 375px 下碰巧撑满、拉宽到 500–1023px 却露出右侧空隙的根因，
 * 都是模板里写死了 max-w / 错位断点（md 浮窗、sm 收窄等）。
 * 用源码契约测试锁住关键类名，避免后续改动把它们悄悄带回来。
 */
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(webRoot, relativePath), "utf8");
}

describe("中宽内联组件占满容器宽度契约", () => {
  it("投票名片 BannerCard 默认 w-full，不再自带 380/400px 上限；关闭按钮只在 lg+ 浮窗显示", () => {
    const source = readSource("components/Vote/BannerCard.vue");
    expect(source).toContain("h-[128px] w-full overflow-hidden rounded-card");
    expect(source).not.toContain("max-w-[380px]");
    expect(source).not.toContain("max-w-[400px]");
    expect(source).toContain("lg:inline-flex");
    expect(source).not.toContain("md:inline-flex");
  });

  it("首页投票入口只在 lg+ 切右下角 400px 浮窗，md 保持内联并避开底部导航栏", () => {
    const source = readSource("pages/index.vue");
    expect(source).not.toContain("px-4 sm:px-0");
    expect(source).not.toContain("sm:px-0");
    expect(source).toContain("lg:fixed lg:bottom-6 lg:right-6 lg:z-40");
    expect(source).toContain("lg:w-[400px]");
    expect(source).not.toContain("md:fixed");
    expect(source).not.toContain("md:w-[400px]");
  });

  it("首页三段切换栏在 <lg 时整行铺满，仅桌面宽屏收窄为紧凑分段器", () => {
    const source = readSource("components/Home/Feed/index.vue");
    expect(source).toContain(
      "grid w-full grid-cols-3 gap-1 rounded-control bg-[#ECEEF1] p-1 dark:bg-zinc-800 lg:inline-flex lg:w-auto lg:self-start"
    );
    expect(source).not.toContain("sm:inline-flex sm:w-auto sm:self-start");
  });

  it("「我的追番」分段器在 <lg 时占满容器，仅桌面宽屏保留 max-w-md 紧凑宽度", () => {
    const source = readSource("components/User/Follow/index.vue");
    expect(source).toContain(
      "relative mb-4 flex w-full items-center rounded-card bg-[#ECEEF1] p-1 dark:bg-zinc-800 lg:max-w-md"
    );
    expect(source).not.toContain("mb-4 flex max-w-md items-center");
  });

  it("索引页内联投票卡片占满左栏，lg+ 由 400px 左栏自然约束；预览弹窗单独限宽 400px", () => {
    const indexSource = readSource("pages/anime-index.vue");
    expect(indexSource).toContain('variant="hero"');
    expect(indexSource).toContain('class="mt-4 w-full"');
    expect(indexSource).not.toContain("max-w-[400px]");

    const voteSource = readSource("pages/vote/[[id]].vue");
    expect(voteSource).toContain("previewCardPoll");
    expect(voteSource).toContain('class="max-w-[400px]"');
  });
});