export interface UserData {
  avatar?: string;
  permission?: {
    admin?: boolean;
    invite?: boolean;
    /** 白名单用户单独覆盖的月度额度；缺省沿用全局 monthlyQuota */
    inviteQuota?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface UserSettings {
  [key: string]: unknown;
}

export interface UserRow {
  id: number;
  email: string;
  name: string;
  password: string;
  /** 0 未验证 / 1 已验证 */
  email_verified: number;
  email_verified_at: Date | null;
  create_time: Date | null;
  data: string | null;
  settings: string | null;
}

export interface User {
  id: number;
  email: string;
  name: string;
  password: string;
  /** 0 未验证 / 1 已验证 */
  email_verified: number;
  email_verified_at: Date | string | null;
  create_time: Date | string | null;
  data: UserData | null;
  settings: UserSettings | null;
  expirationTime?: Date;
}
