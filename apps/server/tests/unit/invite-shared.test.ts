import { describe, it, expect } from "vitest";
import {
  DEFAULT_INVITE_POLICY,
  INVITE_DAY_MS,
  buildInviteExpireOptions,
  deriveInviteCodeStatus,
  evaluateInviteEligibility,
  getBeijingMonthRange,
  maskInviterName,
  normalizeInvitePolicy,
  resolveInviteExpireDays,
  validateInvitePolicy,
} from "@lavaanime/shared";
import type { InvitePolicySettings } from "@lavaanime/shared";

describe("maskInviterName", () => {
  it("空字符串与纯空白返回空串", () => {
    expect(maskInviterName("")).toBe("");
    expect(maskInviterName("   ")).toBe("");
  });

  it("单个字符无论中英文/emoji 都打码为 *", () => {
    expect(maskInviterName("岩")).toBe("*");
    expect(maskInviterName("a")).toBe("*");
    expect(maskInviterName("😀")).toBe("*");
  });

  it("两个字符保留首字符并补 ***", () => {
    expect(maskInviterName("岩浆")).toBe("岩***");
    expect(maskInviterName("ab")).toBe("a***");
    expect(maskInviterName("😀😁")).toBe("😀***");
  });

  it("三个及以上字符保留首尾，按 Unicode 码点处理 emoji", () => {
    expect(maskInviterName("岩浆块a")).toBe("岩***a");
    expect(maskInviterName("Magma")).toBe("M***a");
    expect(maskInviterName("岩浆块")).toBe("岩***块");
    expect(maskInviterName("😀a😁")).toBe("😀***😁");
  });

  it("会先 trim 首尾空白", () => {
    expect(maskInviterName(" 岩浆块a ")).toBe("岩***a");
  });
});

describe("getBeijingMonthRange", () => {
  it("北京时间月初零点对应 UTC 前一日 16:00", () => {
    // 2026-02-01 00:00:00 +08:00 = 2026-01-31T16:00:00Z
    const { start, end } = getBeijingMonthRange(
      new Date("2026-01-31T16:00:00.000Z"),
    );
    expect(start.toISOString()).toBe("2026-01-31T16:00:00.000Z");
    expect(end.toISOString()).toBe("2026-02-28T16:00:00.000Z");
  });

  it("月初前 1ms 仍属于上一个自然月", () => {
    const { start, end } = getBeijingMonthRange(
      new Date("2026-01-31T15:59:59.999Z"),
    );
    expect(start.toISOString()).toBe("2025-12-31T16:00:00.000Z");
    expect(end.toISOString()).toBe("2026-01-31T16:00:00.000Z");
  });

  it("跨年自然月正确", () => {
    // 2027-01-01 00:00:00 +08:00 = 2026-12-31T16:00:00Z
    const { start, end } = getBeijingMonthRange(
      new Date("2026-12-31T16:00:00.000Z"),
    );
    expect(start.toISOString()).toBe("2026-12-31T16:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-31T16:00:00.000Z");
  });

  it("三月自然月按 28 天二月计算", () => {
    const { start, end } = getBeijingMonthRange(
      new Date("2026-03-15T00:00:00.000Z"),
    );
    expect(start.toISOString()).toBe("2026-02-28T16:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-31T16:00:00.000Z");
  });
});

describe("deriveInviteCodeStatus", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");

  it("未使用、未过期、未撤销为 valid", () => {
    expect(deriveInviteCodeStatus({}, now)).toBe("valid");
    expect(
      deriveInviteCodeStatus(
        { expiration_time: new Date(now.getTime() + 1000) },
        now,
      ),
    ).toBe("valid");
  });

  it("code_user 或 use_time 任一有值为 used", () => {
    expect(deriveInviteCodeStatus({ code_user: 3 }, now)).toBe("used");
    expect(deriveInviteCodeStatus({ use_time: now }, now)).toBe("used");
  });

  it("到期时刻等于 now 即视为 expired", () => {
    expect(deriveInviteCodeStatus({ expiration_time: now }, now)).toBe(
      "expired",
    );
    expect(
      deriveInviteCodeStatus(
        { expiration_time: new Date(now.getTime() - 1) },
        now,
      ),
    ).toBe("expired");
  });

  it("撤销优先级最高", () => {
    expect(
      deriveInviteCodeStatus(
        { revoked_at: now, code_user: 3, use_time: now },
        now,
      ),
    ).toBe("revoked");
  });
});

describe("normalizeInvitePolicy", () => {
  it("缺失或非对象时回退默认值", () => {
    expect(normalizeInvitePolicy(null)).toEqual(DEFAULT_INVITE_POLICY);
    expect(normalizeInvitePolicy("bad")).toEqual(DEFAULT_INVITE_POLICY);
    expect(normalizeInvitePolicy({})).toEqual(DEFAULT_INVITE_POLICY);
  });

  it("保留合法字段，非法字段逐项回退", () => {
    const result = normalizeInvitePolicy({
      enabled: false,
      requireVerifiedEmail: false,
      minRegisterDays: -1,
      monthlyQuota: 999,
      defaultExpireDays: 14,
      allowNeverExpire: false,
      maxExpireDays: null,
    });
    expect(result.enabled).toBe(false);
    expect(result.requireVerifiedEmail).toBe(false);
    expect(result.minRegisterDays).toBe(DEFAULT_INVITE_POLICY.minRegisterDays);
    expect(result.monthlyQuota).toBe(DEFAULT_INVITE_POLICY.monthlyQuota);
    expect(result.defaultExpireDays).toBe(14);
    expect(result.allowNeverExpire).toBe(false);
    expect(result.maxExpireDays).toBeNull();
  });

  it("不允许无期限但默认值为 null 时回退到最大天数或默认 7 天", () => {
    expect(
      normalizeInvitePolicy({
        allowNeverExpire: false,
        defaultExpireDays: null,
        maxExpireDays: 15,
      }).defaultExpireDays,
    ).toBe(15);
    expect(
      normalizeInvitePolicy({
        allowNeverExpire: false,
        defaultExpireDays: null,
        maxExpireDays: null,
      }).defaultExpireDays,
    ).toBe(7);
  });

  it("默认天数超过最大天数时收敛到最大天数", () => {
    expect(
      normalizeInvitePolicy({ defaultExpireDays: 60, maxExpireDays: 30 })
        .defaultExpireDays,
    ).toBe(30);
  });
});

describe("validateInvitePolicy", () => {
  it("默认策略自洽", () => {
    expect(validateInvitePolicy(DEFAULT_INVITE_POLICY)).toBeNull();
  });

  it("不允许无期限但默认无期限时报错", () => {
    const policy: InvitePolicySettings = {
      ...DEFAULT_INVITE_POLICY,
      allowNeverExpire: false,
      defaultExpireDays: null,
    };
    expect(validateInvitePolicy(policy)).toContain("无期限");
  });

  it("默认有效期大于最大有效期时报错", () => {
    const policy: InvitePolicySettings = {
      ...DEFAULT_INVITE_POLICY,
      defaultExpireDays: 60,
      maxExpireDays: 30,
    };
    expect(validateInvitePolicy(policy)).toContain("最大有效期");
  });
});

describe("evaluateInviteEligibility", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");
  const oldUser = {
    email_verified: 1,
    create_time: new Date(now.getTime() - 60 * INVITE_DAY_MS),
    permission: {},
  };

  it("全部满足时可生成", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: oldUser,
      usedCount: 0,
    });
    expect(result.canCreate).toBe(true);
    expect(result.email.satisfied).toBe(true);
    expect(result.registerDays.satisfied).toBe(true);
    expect(result.quota.remaining).toBe(2);
    expect(result.blockedReason).toBeNull();
  });

  it("总开关关闭时不可生成", () => {
    const result = evaluateInviteEligibility({
      policy: { ...DEFAULT_INVITE_POLICY, enabled: false },
      now,
      user: oldUser,
      usedCount: 0,
    });
    expect(result.enabled).toBe(false);
    expect(result.canCreate).toBe(false);
    expect(result.blockedReason).toContain("关闭");
  });

  it("要求邮箱验证但未验证时不可生成", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: { ...oldUser, email_verified: 0 },
      usedCount: 0,
    });
    expect(result.email.satisfied).toBe(false);
    expect(result.canCreate).toBe(false);
    expect(result.blockedReason).toContain("邮箱");
  });

  it("关闭邮箱验证要求后未验证也可生成", () => {
    const result = evaluateInviteEligibility({
      policy: { ...DEFAULT_INVITE_POLICY, requireVerifiedEmail: false },
      now,
      user: { ...oldUser, email_verified: 0 },
      usedCount: 0,
    });
    expect(result.email.satisfied).toBe(true);
    expect(result.canCreate).toBe(true);
  });

  it("注册天数不足时返回已注册天数与剩余天数", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        ...oldUser,
        create_time: new Date(now.getTime() - 12 * INVITE_DAY_MS),
      },
      usedCount: 0,
    });
    expect(result.registerDays.registeredDays).toBe(12);
    expect(result.registerDays.remainingDays).toBe(18);
    expect(result.registerDays.satisfied).toBe(false);
    expect(result.canCreate).toBe(false);
    expect(result.blockedReason).toContain("30 天");
  });

  it("刚好满 minRegisterDays 即满足", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        ...oldUser,
        create_time: new Date(now.getTime() - 30 * INVITE_DAY_MS),
      },
      usedCount: 0,
    });
    expect(result.registerDays.satisfied).toBe(true);
    expect(result.registerDays.remainingDays).toBe(0);
  });

  it("minRegisterDays 为 0 时不限制注册天数", () => {
    const result = evaluateInviteEligibility({
      policy: { ...DEFAULT_INVITE_POLICY, minRegisterDays: 0 },
      now,
      user: { ...oldUser, create_time: now },
      usedCount: 0,
    });
    expect(result.registerDays.satisfied).toBe(true);
    expect(result.registerDays.remainingDays).toBe(0);
  });

  it("白名单豁免邮箱验证与注册天数限制", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        email_verified: 0,
        create_time: new Date(now.getTime() - INVITE_DAY_MS),
        permission: { invite: true },
      },
      usedCount: 0,
    });
    expect(result.whitelisted).toBe(true);
    expect(result.email.exempt).toBe(true);
    expect(result.email.satisfied).toBe(true);
    expect(result.registerDays.exempt).toBe(true);
    expect(result.registerDays.satisfied).toBe(true);
    expect(result.canCreate).toBe(true);
    expect(result.quota.effectiveQuota).toBe(2);
  });

  it("白名单可使用单人覆盖额度，留空沿用全局额度", () => {
    const overridden = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        ...oldUser,
        permission: { invite: true, inviteQuota: 5 },
      },
      usedCount: 3,
    });
    expect(overridden.quota.overridden).toBe(true);
    expect(overridden.quota.effectiveQuota).toBe(5);
    expect(overridden.quota.remaining).toBe(2);
    expect(overridden.canCreate).toBe(true);

    const ignored = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        ...oldUser,
        permission: { inviteQuota: 5 },
      },
      usedCount: 1,
    });
    expect(ignored.quota.overridden).toBe(false);
    expect(ignored.quota.effectiveQuota).toBe(2);
    expect(ignored.quota.remaining).toBe(1);
  });

  it("单人覆盖额度为 0 时不可生成", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: {
        ...oldUser,
        permission: { invite: true, inviteQuota: 0 },
      },
      usedCount: 0,
    });
    expect(result.quota.overridden).toBe(true);
    expect(result.quota.remaining).toBe(0);
    expect(result.quota.satisfied).toBe(false);
    expect(result.canCreate).toBe(false);
  });

  it("本月已用满额度时不可生成", () => {
    const result = evaluateInviteEligibility({
      policy: DEFAULT_INVITE_POLICY,
      now,
      user: oldUser,
      usedCount: 2,
    });
    expect(result.quota.usedCount).toBe(2);
    expect(result.quota.remaining).toBe(0);
    expect(result.quota.satisfied).toBe(false);
    expect(result.canCreate).toBe(false);
    expect(result.blockedReason).toContain("额度");
  });

  it("月度额度为 0 时不可生成", () => {
    const result = evaluateInviteEligibility({
      policy: { ...DEFAULT_INVITE_POLICY, monthlyQuota: 0 },
      now,
      user: oldUser,
      usedCount: 0,
    });
    expect(result.quota.remaining).toBe(0);
    expect(result.canCreate).toBe(false);
  });
});

describe("resolveInviteExpireDays", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");

  it("未传时使用策略默认 7 天", () => {
    const result = resolveInviteExpireDays({
      requestedExpireDays: undefined,
      policy: DEFAULT_INVITE_POLICY,
      now,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.expireDays).toBe(7);
      expect(result.expirationTime?.toISOString()).toBe(
        new Date(now.getTime() + 7 * INVITE_DAY_MS).toISOString(),
      );
    }
  });

  it("支持 30 / 90 天并精确计算到期时间", () => {
    for (const days of [30, 90]) {
      const result = resolveInviteExpireDays({
        requestedExpireDays: days,
        policy: DEFAULT_INVITE_POLICY,
        now,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.expireDays).toBe(days);
        expect(result.expirationTime?.toISOString()).toBe(
          new Date(now.getTime() + days * INVITE_DAY_MS).toISOString(),
        );
      }
    }
  });

  it("允许无期限时 null 返回无到期时间", () => {
    const result = resolveInviteExpireDays({
      requestedExpireDays: null,
      policy: DEFAULT_INVITE_POLICY,
      now,
    });
    expect(result).toEqual({
      ok: true,
      expireDays: null,
      expirationTime: null,
    });
  });

  it("关闭无期限后拒绝 null", () => {
    const result = resolveInviteExpireDays({
      requestedExpireDays: null,
      policy: { ...DEFAULT_INVITE_POLICY, allowNeverExpire: false },
      now,
    });
    expect(result.ok).toBe(false);
  });

  it("受最大有效期上限约束", () => {
    const policy: InvitePolicySettings = {
      ...DEFAULT_INVITE_POLICY,
      maxExpireDays: 30,
    };
    expect(
      resolveInviteExpireDays({ requestedExpireDays: 30, policy, now }).ok,
    ).toBe(true);
    const over = resolveInviteExpireDays({
      requestedExpireDays: 31,
      policy,
      now,
    });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.message).toContain("30");
  });

  it("拒绝非法天数", () => {
    for (const days of [0, -1, 1.5, 3651, Number.NaN]) {
      const result = resolveInviteExpireDays({
        requestedExpireDays: days,
        policy: DEFAULT_INVITE_POLICY,
        now,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("策略默认无期限且允许无期限时返回 null", () => {
    const result = resolveInviteExpireDays({
      requestedExpireDays: undefined,
      policy: { ...DEFAULT_INVITE_POLICY, defaultExpireDays: null },
      now,
    });
    expect(result).toEqual({
      ok: true,
      expireDays: null,
      expirationTime: null,
    });
  });
});

describe("buildInviteExpireOptions", () => {
  it("默认策略提供 7 / 30 / 90 天与无期限", () => {
    expect(buildInviteExpireOptions(DEFAULT_INVITE_POLICY)).toEqual([
      7,
      30,
      90,
      null,
    ]);
  });

  it("关闭无期限后移除 null 选项", () => {
    expect(
      buildInviteExpireOptions({
        ...DEFAULT_INVITE_POLICY,
        allowNeverExpire: false,
      }),
    ).toEqual([7, 30, 90]);
  });

  it("最大有效期过滤超出选项并保留上限选项", () => {
    expect(
      buildInviteExpireOptions({
        ...DEFAULT_INVITE_POLICY,
        maxExpireDays: 30,
      }),
    ).toEqual([7, 30, null]);
    expect(
      buildInviteExpireOptions({
        ...DEFAULT_INVITE_POLICY,
        maxExpireDays: 3,
      }),
    ).toEqual([3, null]);
  });

  it("包含自定义默认天数并去重排序", () => {
    expect(
      buildInviteExpireOptions({
        ...DEFAULT_INVITE_POLICY,
        defaultExpireDays: 14,
        allowNeverExpire: false,
        maxExpireDays: 30,
      }),
    ).toEqual([7, 14, 30]);
  });
});
