import { describe, it, expect } from "vitest";
import {
  convertDdpComments,
  convertDdpMode,
  parseBangumiSubjectId,
  parseDdpColor,
  parseDdpComment,
} from "../../common/tools/danmaku.js";

describe("parseBangumiSubjectId", () => {
  it("解析 bangumi.tv / bgm.tv 条目链接", () => {
    expect(parseBangumiSubjectId("https://bangumi.tv/subject/11514")).toBe(11514);
    expect(parseBangumiSubjectId("https://bgm.tv/subject/8")).toBe(8);
    expect(parseBangumiSubjectId("http://bangumi.tv/subject/328609/")).toBe(328609);
  });

  it("非 Bangumi 链接或畸形链接返回 null", () => {
    expect(parseBangumiSubjectId("https://myanimelist.net/anime/1224")).toBeNull();
    expect(parseBangumiSubjectId("https://bangumi.tv/subject/abc")).toBeNull();
    expect(parseBangumiSubjectId("https://bangumi.tv/subject/0")).toBeNull();
    expect(parseBangumiSubjectId(null)).toBeNull();
    expect(parseBangumiSubjectId(undefined)).toBeNull();
    expect(parseBangumiSubjectId("")).toBeNull();
  });
});

describe("parseDdpColor", () => {
  it("十进制整数转 #rrggbb", () => {
    expect(parseDdpColor(16777215)).toBe("#ffffff");
    expect(parseDdpColor(0)).toBe("#000000");
    expect(parseDdpColor(16711680)).toBe("#ff0000");
  });

  it("非法颜色回退到白色", () => {
    expect(parseDdpColor(-1)).toBe("#ffffff");
    expect(parseDdpColor(Number.NaN)).toBe("#ffffff");
    expect(parseDdpColor(0x1000000)).toBe("#ffffff");
  });
});

describe("convertDdpMode", () => {
  it("1/2/3/6 为滚动, 5 顶部, 4 底部", () => {
    expect(convertDdpMode(1)).toBe(0);
    expect(convertDdpMode(2)).toBe(0);
    expect(convertDdpMode(3)).toBe(0);
    expect(convertDdpMode(6)).toBe(0);
    expect(convertDdpMode(5)).toBe(1);
    expect(convertDdpMode(4)).toBe(2);
  });
});

describe("parseDdpComment", () => {
  it("解析 p 字段与文本", () => {
    expect(parseDdpComment({ cid: 1, p: "12.5,1,16777215,0", m: "hello" })).toEqual({
      time: 12.5,
      mode: 0,
      color: "#ffffff",
      text: "hello",
    });
    expect(parseDdpComment({ cid: 2, p: "3,5,16711680,9", m: "顶部" })).toEqual({
      time: 3,
      mode: 1,
      color: "#ff0000",
      text: "顶部",
    });
  });

  it("空文本 / 非法时间 / 缺失 p 的条目丢弃", () => {
    expect(parseDdpComment({ cid: 1, p: "1,1,0,0", m: "" })).toBeNull();
    expect(parseDdpComment({ cid: 1, p: "1,1,0,0", m: "   " })).toBeNull();
    expect(parseDdpComment({ cid: 1, p: "abc,1,0,0", m: "x" })).toBeNull();
    expect(parseDdpComment({ cid: 1, p: "-1,1,0,0", m: "x" })).toBeNull();
    expect(parseDdpComment({ cid: 1, p: "", m: "x" })).toBeNull();
  });
});

describe("convertDdpComments", () => {
  it("按时间升序并过滤非法条目", () => {
    const result = convertDdpComments([
      { cid: 1, p: "5,1,16711680,0", m: "b" },
      { cid: 2, p: "1,5,16777215,0", m: "a" },
      { cid: 3, p: "bad", m: "x" },
      { cid: 4, p: "2,4,0,0", m: "" },
    ]);

    expect(result).toEqual([
      { time: 1, mode: 1, color: "#ffffff", text: "a" },
      { time: 5, mode: 0, color: "#ff0000", text: "b" },
    ]);
  });

  it("空 / null 输入返回空数组", () => {
    expect(convertDdpComments([])).toEqual([]);
    expect(convertDdpComments(null)).toEqual([]);
    expect(convertDdpComments(undefined)).toEqual([]);
  });
});
