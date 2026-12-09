import { describe, it, expect } from "vitest";
import {
  getSiteSetting,
  setSiteSetting,
} from "../../services/v2/site/setting.js";
import { setSiteSettingBodySchema, siteSettingKeys } from "../../schemas/v2/site/setting.js";

describe("getSiteSetting", () => {
  it("存在的 key 应返回 JSON 解析后的值", async () => {
    const result = await getSiteSetting("site_name");
    expect(result).toBe("LavaAnime Test");
  });

  it("不存在的 key 应返回 null", async () => {
    const result = await getSiteSetting("nonexistent_key_xyz");
    expect(result).toBeNull();
  });
});

describe("setSiteSetting", () => {
  it("设置字符串值后 get 应返回相同值", async () => {
    const key = `test_str_${Date.now()}`;
    await setSiteSetting(key, "hello");
    const result = await getSiteSetting(key);
    expect(result).toBe("hello");
  });

  it("设置对象值后 get 应返回解析后的对象", async () => {
    const key = `test_obj_${Date.now()}`;
    const obj = { foo: "bar", num: 42 };
    await setSiteSetting(key, obj);
    const result = await getSiteSetting(key);
    expect(result).toEqual(obj);
  });

  it("设置数值后 get 应返回数值", async () => {
    const key = `test_num_${Date.now()}`;
    await setSiteSetting(key, 123);
    const result = await getSiteSetting(key);
    expect(result).toBe(123);
  });

  it("重复设置相同 key 应覆盖旧值", async () => {
    const key = `test_ovr_${Date.now()}`;
    await setSiteSetting(key, "first");
    await setSiteSetting(key, "second");
    const result = await getSiteSetting(key);
    expect(result).toBe("second");
  });
});

describe("siteSettingKeys 白名单", () => {
  it("应允许本次新增的 homeCollections 与 siteInfo", () => {
    expect(siteSettingKeys).toContain("homeCollections");
    expect(siteSettingKeys).toContain("siteInfo");
  });

  it("应拒绝白名单之外的 key", () => {
    const result = setSiteSettingBodySchema.safeParse({
      key: "notAllowedKey",
      value: "x",
    });
    expect(result.success).toBe(false);
  });

  it("应接受 homeCollections 的对象数组", () => {
    const result = setSiteSettingBodySchema.safeParse({
      key: "homeCollections",
      value: [
        {
          id: "2026-1",
          title: "测试合集",
          subtitle: "",
          background: "",
          content: [{ title: "分组", anime: [1, 2] }],
        },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe("homeCollections / siteInfo 持久化", () => {
  it("应能按原结构写回并读出", async () => {
    const homeCollections = [
      {
        id: "2026-1",
        title: "测试合集",
        subtitle: "副标题",
        background: "",
        content: [{ title: "分组", anime: [1, 2, 3] }],
      },
    ];
    await setSiteSetting("homeCollections", homeCollections);
    expect(await getSiteSetting("homeCollections")).toEqual(homeCollections);

    const siteInfo = {
      name: "测试站点",
      shortName: "测试",
      description: "测试描述",
    };
    await setSiteSetting("siteInfo", siteInfo);
    expect(await getSiteSetting("siteInfo")).toEqual(siteInfo);
  });
});
