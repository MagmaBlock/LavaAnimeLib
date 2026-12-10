import { describe, it, expect } from "vitest";
import {
  transformBangumiImageUrl,
  type BangumiImageConfig,
} from "../../common/tools/bangumi-image.js";

const baseConfig: BangumiImageConfig = {
  enabled: false,
  baseUrl: "https://images.example.com/bgm",
  size: "large",
  suffix: "/poster",
};

const bgmUrl = "https://lain.bgm.tv/pic/cover/l/17/c7/554779_oPitO.jpg";

describe("transformBangumiImageUrl", () => {
  it("null/undefined/空字符串输入应返回 null", () => {
    expect(transformBangumiImageUrl(null, baseConfig)).toBeNull();
    expect(transformBangumiImageUrl(undefined, baseConfig)).toBeNull();
    expect(transformBangumiImageUrl("", baseConfig)).toBeNull();
  });

  it("关闭时地址保持原样，不附加尺寸或后缀", () => {
    expect(
      transformBangumiImageUrl(bgmUrl, { ...baseConfig, enabled: false }, { appendSuffix: true })
    ).toBe(bgmUrl);
  });

  it("开启时替换基础地址、尺寸和后缀", () => {
    expect(
      transformBangumiImageUrl(
        bgmUrl,
        { ...baseConfig, enabled: true, size: "common" },
        { appendSuffix: true }
      )
    ).toBe("https://images.example.com/bgm/pic/cover/c/17/c7/554779_oPitO.jpg/poster");
  });

  it("所有 Bangumi 尺寸段都应被替换", () => {
    const expected = { large: "l", common: "c", medium: "m", small: "s", grid: "g" };
    for (const [size, segment] of Object.entries(expected)) {
      expect(
        transformBangumiImageUrl(bgmUrl, {
          ...baseConfig,
          enabled: true,
          size: size as BangumiImageConfig["size"],
        })
      ).toBe(`https://images.example.com/bgm/pic/cover/${segment}/17/c7/554779_oPitO.jpg`);
    }
  });

  it("支持请求参数作为后缀", () => {
    expect(
      transformBangumiImageUrl(
        bgmUrl,
        { ...baseConfig, enabled: true, suffix: "?x-oss-process=image/resize,w_400" },
        { appendSuffix: true }
      )
    ).toBe(
      "https://images.example.com/bgm/pic/cover/l/17/c7/554779_oPitO.jpg?x-oss-process=image/resize,w_400"
    );
  });

  it("后缀为空时不追加任何内容", () => {
    expect(
      transformBangumiImageUrl(
        bgmUrl,
        { ...baseConfig, enabled: true, suffix: "" },
        { appendSuffix: true }
      )
    ).toBe("https://images.example.com/bgm/pic/cover/l/17/c7/554779_oPitO.jpg");
  });

  it("非 Bangumi 图片站地址保持不变", () => {
    const custom = "https://example.com/uploads/poster.jpg";
    expect(transformBangumiImageUrl(custom, { ...baseConfig, enabled: true })).toBe(custom);
    expect(
      transformBangumiImageUrl(custom, { ...baseConfig, enabled: true }, { appendSuffix: true })
    ).toBe(custom);
  });

  it("仅匹配 lain.bgm.tv，不误伤相似域名", () => {
    const evil = "https://lain.bgm.tv.evil.example.com/pic/cover/l/1.jpg";
    expect(transformBangumiImageUrl(evil, { ...baseConfig, enabled: true })).toBe(evil);
  });

  it("支持 http 协议且匹配不区分大小写", () => {
    expect(
      transformBangumiImageUrl("http://LAIN.bgm.tv/pic/cover/l/1.jpg", {
        ...baseConfig,
        enabled: true,
      })
    ).toBe("https://images.example.com/bgm/pic/cover/l/1.jpg");
  });

  it("非封面路径只替换基础地址，不改尺寸也不追加后缀", () => {
    const charUrl = "https://lain.bgm.tv/pic/char/l/1.jpg";
    expect(
      transformBangumiImageUrl(charUrl, { ...baseConfig, enabled: true }, { appendSuffix: true })
    ).toBe("https://images.example.com/bgm/pic/char/l/1.jpg");
  });

  it("基础地址末尾多余斜杠会被去掉", () => {
    expect(
      transformBangumiImageUrl(bgmUrl, {
        ...baseConfig,
        enabled: true,
        baseUrl: "https://images.example.com/bgm///",
      })
    ).toBe("https://images.example.com/bgm/pic/cover/l/17/c7/554779_oPitO.jpg");
  });

  it("基础地址为空时保持原地址", () => {
    expect(
      transformBangumiImageUrl(bgmUrl, { ...baseConfig, enabled: true, baseUrl: "" })
    ).toBe(bgmUrl);
  });
});
