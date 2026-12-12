import { describe, expect, it } from "vitest";
import {
  clearAnimePreference,
  createDefaultSubtitlePreference,
  getEnabledPreference,
  getGroupPreference,
  languagePreferenceFromTrack,
  setEnabledPreference,
  setGroupPreference,
  setLanguagePreference,
  SUBTITLE_PREFERENCE_LIMIT,
} from "../composables/subtitle-preference";

describe("subtitle preferences", () => {
  it("defaults to auto + enabled", () => {
    const preference = createDefaultSubtitlePreference();
    expect(preference.language).toBe("auto");
    expect(getEnabledPreference(preference, 1)).toBe(true);
    expect(getGroupPreference(preference, 1)).toBeNull();
  });

  it("remembers enabled state per anime", () => {
    let preference = createDefaultSubtitlePreference();
    preference = setEnabledPreference(preference, 1, false);
    preference = setEnabledPreference(preference, 2, true);
    expect(getEnabledPreference(preference, 1)).toBe(false);
    expect(getEnabledPreference(preference, 2)).toBe(true);
    expect(getEnabledPreference(preference, 3)).toBe(true);
  });

  it("remembers and clears group per anime", () => {
    let preference = createDefaultSubtitlePreference();
    preference = setGroupPreference(preference, 1, "lolihouse");
    expect(getGroupPreference(preference, 1)).toBe("lolihouse");
    preference = setGroupPreference(preference, 1, null);
    expect(getGroupPreference(preference, 1)).toBeNull();
  });

  it("remembers the global language preference", () => {
    const preference = setLanguagePreference(
      createDefaultSubtitlePreference(),
      "zh-Hant",
    );
    expect(preference.language).toBe("zh-Hant");
    expect(languagePreferenceFromTrack("zh-Hans")).toBe("zh-Hans");
    expect(languagePreferenceFromTrack("other")).toBe("auto");
  });

  it("clears one anime without touching others", () => {
    let preference = createDefaultSubtitlePreference();
    preference = setEnabledPreference(preference, 1, false);
    preference = setGroupPreference(preference, 1, "a");
    preference = setEnabledPreference(preference, 2, false);
    preference = setGroupPreference(preference, 2, "b");
    preference = clearAnimePreference(preference, 1);
    expect(getEnabledPreference(preference, 1)).toBe(true);
    expect(getGroupPreference(preference, 1)).toBeNull();
    expect(getEnabledPreference(preference, 2)).toBe(false);
    expect(getGroupPreference(preference, 2)).toBe("b");
  });

  it("caps stored anime entries", () => {
    let preference = createDefaultSubtitlePreference();
    for (let index = 0; index < SUBTITLE_PREFERENCE_LIMIT + 5; index++) {
      preference = setEnabledPreference(preference, index, false);
    }
    expect(Object.keys(preference.enabledByAnime)).toHaveLength(
      SUBTITLE_PREFERENCE_LIMIT,
    );
    expect(getEnabledPreference(preference, SUBTITLE_PREFERENCE_LIMIT + 4)).toBe(
      false,
    );
    expect(getEnabledPreference(preference, 0)).toBe(true);
  });
});
