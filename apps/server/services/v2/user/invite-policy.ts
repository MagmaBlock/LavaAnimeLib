import {
  DEFAULT_INVITE_POLICY,
  normalizeInvitePolicy,
  validateInvitePolicy,
} from "@lavaanime/shared";
import type { InvitePolicySettings } from "@lavaanime/shared";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";

export const INVITE_POLICY_SETTINGS_KEY = "invite_policy";

export class InvitePolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvitePolicyError";
  }
}

const CACHE_TTL_MS = 10_000;
let cachedPolicy: InvitePolicySettings | null = null;
let cacheExpiresAt = 0;

export function invalidateInvitePolicyCache(): void {
  cachedPolicy = null;
  cacheExpiresAt = 0;
}

export async function getInvitePolicy(): Promise<InvitePolicySettings> {
  if (cachedPolicy && Date.now() < cacheExpiresAt) return cachedPolicy;

  const raw = await getSiteSetting(INVITE_POLICY_SETTINGS_KEY);
  cachedPolicy = normalizeInvitePolicy(raw ?? DEFAULT_INVITE_POLICY);
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return cachedPolicy;
}

export async function updateInvitePolicy(
  input: Partial<InvitePolicySettings>,
): Promise<InvitePolicySettings> {
  const current = await getInvitePolicy();
  const patch: Partial<InvitePolicySettings> = {};
  for (const key of Object.keys(input) as Array<keyof InvitePolicySettings>) {
    const value = input[key];
    if (value !== undefined) {
      (patch as Record<string, unknown>)[key] = value;
    }
  }
  const merged = normalizeInvitePolicy({ ...current, ...patch });
  const error = validateInvitePolicy(merged);
  if (error) throw new InvitePolicyError(error);

  await setSiteSetting(INVITE_POLICY_SETTINGS_KEY, merged);
  cachedPolicy = merged;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return merged;
}
