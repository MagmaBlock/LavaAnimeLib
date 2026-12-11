import { z } from "zod";
import type { FileProbeAdminSettings } from "@lavaanime/shared";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";

export const FILE_PROBE_SETTINGS_KEY = "file_probe_settings";

export const DEFAULT_FILE_PROBE_SETTINGS: FileProbeAdminSettings = {
  autoProbeOnSync: true,
  dripEnabled: true,
  dripIntervalMinutes: 60,
  dripBatchSize: 20,
};

const settingsSchema = z.object({
  autoProbeOnSync: z.boolean(),
  dripEnabled: z.boolean(),
  dripIntervalMinutes: z.number().int().min(10).max(1440),
  dripBatchSize: z.number().int().min(1).max(100),
});

const CACHE_TTL_MS = 10_000;
let cachedSettings: FileProbeAdminSettings | null = null;
let cacheExpiresAt = 0;

function normalizeSettings(raw: unknown): FileProbeAdminSettings {
  const input =
    raw && typeof raw === "object"
      ? (raw as Partial<Record<keyof FileProbeAdminSettings, unknown>>)
      : {};

  return settingsSchema.parse({
    autoProbeOnSync:
      typeof input.autoProbeOnSync === "boolean"
        ? input.autoProbeOnSync
        : DEFAULT_FILE_PROBE_SETTINGS.autoProbeOnSync,
    dripEnabled:
      typeof input.dripEnabled === "boolean"
        ? input.dripEnabled
        : DEFAULT_FILE_PROBE_SETTINGS.dripEnabled,
    dripIntervalMinutes:
      typeof input.dripIntervalMinutes === "number"
        ? input.dripIntervalMinutes
        : DEFAULT_FILE_PROBE_SETTINGS.dripIntervalMinutes,
    dripBatchSize:
      typeof input.dripBatchSize === "number"
        ? input.dripBatchSize
        : DEFAULT_FILE_PROBE_SETTINGS.dripBatchSize,
  });
}

export async function getFileProbeSettings(): Promise<FileProbeAdminSettings> {
  if (cachedSettings && Date.now() < cacheExpiresAt) return cachedSettings;

  const raw = await getSiteSetting(FILE_PROBE_SETTINGS_KEY);
  cachedSettings = normalizeSettings(raw);
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return cachedSettings;
}

export async function updateFileProbeSettings(
  input: Partial<FileProbeAdminSettings>,
): Promise<FileProbeAdminSettings> {
  const current = await getFileProbeSettings();
  const next = normalizeSettings({ ...current, ...input });
  await setSiteSetting(FILE_PROBE_SETTINGS_KEY, next);
  cachedSettings = next;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return next;
}

export function invalidateFileProbeSettingsCache(): void {
  cachedSettings = null;
  cacheExpiresAt = 0;
}
