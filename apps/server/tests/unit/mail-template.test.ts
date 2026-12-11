import { describe, it, expect } from "vitest";
import {
  buildCodeMail,
  buildTestMail,
} from "../../services/v2/system/mail-template.js";

describe("buildCodeMail", () => {
  it("主题包含站点名与用途，正文同时有验证码和有效期", () => {
    const content = buildCodeMail({
      code: "123456",
      purpose: "reset_password",
      siteName: "测试站点",
      ttlMinutes: 10,
    });

    expect(content.subject).toBe("【测试站点】重置密码验证码");
    expect(content.text).toContain("123456");
    expect(content.text).toContain("10 分钟内有效");
    expect(content.text).toContain("请勿将验证码转发给任何人");
    expect(content.html).toContain("123456");
    expect(content.html).toContain("测试站点");
  });

  it("HTML 转义站点名，避免设置项注入标签", () => {
    const content = buildCodeMail({
      code: "654321",
      purpose: "login",
      siteName: "<script>alert(1)</script>",
    });

    expect(content.html).not.toContain("<script>alert(1)</script>");
    expect(content.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("不传站点名时回退默认名", () => {
    const content = buildCodeMail({ code: "000111", purpose: "verify_email" });
    expect(content.subject).toContain("熔岩番剧库");
    expect(content.subject).toContain("验证邮箱");
  });
});

describe("buildTestMail", () => {
  it("说明这是测试邮件且不包含验证码", () => {
    const content = buildTestMail("熔岩番剧库");
    expect(content.subject).toContain("邮件服务测试");
    expect(content.text).toContain("SMTP 配置可用");
    expect(content.text).not.toMatch(/\d{6}/);
  });
});
