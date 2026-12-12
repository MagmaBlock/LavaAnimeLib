import { describe, expect, it } from "vitest";
import type { AnimeFileItem, FileParseResult } from "@lavaanime/shared";
import {
  buildSubtitleTracks,
  cleanSubtitleDisplayName,
  detectSubtitleLanguage,
  extractGroupKeys,
  isSpecialFile,
  isTrackForVideo,
  selectAutoSubtitle,
} from "../composables/subtitle-selection";
import { createDefaultSubtitlePreference } from "../composables/subtitle-preference";

interface MakeFileOptions {
  episode?: string;
  groups?: string[];
  subtitleTags?: string[];
  animeTitle?: string;
  otherInfo?: string[];
}

function makeFile(name: string, options: MakeFileOptions = {}): AnimeFileItem {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  const type = ["ass", "ssa", "srt", "vtt"].includes(extension)
    ? "subtitle"
    : "video";
  const parseResult: FileParseResult = {
    animeTitle: options.animeTitle ?? "Frieren",
    animeYear: null,
    episode: options.episode,
    extensionName: {
      result: type === "subtitle" ? `${extension.toUpperCase()}外挂字幕` : "MKV视频",
      type,
      raw: extension,
      trueName: name.replace(/\.[^.]+$/, ""),
    },
    fileName: name,
    groups: (options.groups ?? []).map((group) => ({
      result: group,
      raw: group,
      type: "group",
    })),
    videoSubtitle: (options.subtitleTags ?? []).map((tag) => ({
      result: tag,
      raw: tag,
      type: "subtitle",
    })),
  };
  const file = {
    name,
    size: 1,
    type: "file",
    modified: null,
    drives: [],
    parseResult,
    animeTitle: parseResult.animeTitle,
    animeYear: null,
    episode: parseResult.episode,
    extensionName: parseResult.extensionName,
    fileName: name,
    groups: parseResult.groups,
    videoSubtitle: parseResult.videoSubtitle,
  } as AnimeFileItem & { otherInfo?: Array<{ result: string; type: string }> };
  if (options.otherInfo) {
    file.otherInfo = options.otherInfo.map((result) => ({
      result,
      type: "other",
    }));
    (file.parseResult as FileParseResult & { otherInfo?: unknown }).otherInfo =
      file.otherInfo;
  }
  return file;
}

describe("detectSubtitleLanguage", () => {
  it.each([
    ["[LoliHouse] Frieren - 01 [CHS].ass", "zh-Hans"],
    ["[LoliHouse] Frieren - 01 [SC].ass", "zh-Hans"],
    ["[LoliHouse] Frieren - 01 [GB].ass", "zh-Hans"],
    ["[LoliHouse] Frieren - 01 [BIG5].ass", "zh-Hant"],
    ["[LoliHouse] Frieren - 01 [CHS&JPN].ass", "zh-Hans-JP"],
    ["[LoliHouse] Frieren - 01 [简日].ass", "zh-Hans-JP"],
    ["[LoliHouse] Frieren - 01 [简日双语].ass", "zh-Hans-JP"],
    ["[LoliHouse] Frieren - 01 [简繁].ass", "zh-Hans-Hant"],
    ["[LoliHouse] Frieren - 01 [繁中].ass", "zh-Hant"],
    ["[LoliHouse] Frieren - 01 [zh-Hans].ass", "zh-Hans"],
    ["[LoliHouse] Frieren - 01 [zh-Hant].ass", "zh-Hant"],
    ["[LoliHouse] Frieren - 01.chs.ass", "zh-Hans"],
    ["[LoliHouse] Frieren - 01.cht.ass", "zh-Hant"],
    ["[LoliHouse] Frieren - 01 [CHS&CHT&JPN].ass", "zh-Hans-Hant-JP"],
    ["[LoliHouse] Frieren - 01 [1080p].ass", "other"],
    ["[LoliHouse] Frieren - 01 [LoliHouse].ass", "other"],
    ["SPY x FAMILY - 01 [CHS].ass", "zh-Hans"],
  ])("%s -> %s", (name, expected) => {
    expect(detectSubtitleLanguage(name).language).toBe(expected);
  });

  it("uses structured parser tags when the raw name is ambiguous", () => {
    expect(
      detectSubtitleLanguage("[LoliHouse] Frieren - 01.ass", {
        videoSubtitle: [{ result: "繁日双语", raw: "", type: "subtitle" }],
      } as FileParseResult).language,
    ).toBe("zh-Hant-JP");
  });
});

describe("group detection", () => {
  it("keeps real groups and drops language/quality pseudo groups", () => {
    expect(extractGroupKeys(makeFile("a.ass", { groups: ["LoliHouse"] }).parseResult)).toEqual([
      "lolihouse",
    ]);
    expect(extractGroupKeys(makeFile("a.ass", { groups: ["CHS"] }).parseResult)).toEqual([]);
    expect(extractGroupKeys(makeFile("a.ass", { groups: ["1080p"] }).parseResult)).toEqual([]);
    expect(extractGroupKeys(makeFile("a.ass", { groups: ["简繁"] }).parseResult)).toEqual([]);
  });
});

describe("special detection", () => {
  it("detects SP/OVA/NCOP but not SPY", () => {
    expect(isSpecialFile("[G] Anime - SP01 [CHS].ass")).toBe(true);
    expect(isSpecialFile("[G] Anime - OVA [CHS].ass")).toBe(true);
    expect(isSpecialFile("[G] Anime - NCOP [CHS].ass")).toBe(true);
    expect(isSpecialFile("SPY x FAMILY - 01 [CHS].ass")).toBe(false);
  });

  it("uses parser otherInfo when present", () => {
    const file = makeFile("[G] Anime - 01.ass", { otherInfo: ["SP"] });
    expect(isSpecialFile(file.name, file.parseResult)).toBe(true);
  });
});

describe("buildSubtitleTracks / selectAutoSubtitle", () => {
  const video = makeFile("[LoliHouse] Frieren - 01 [1080p].mkv", {
    episode: "1",
    groups: ["LoliHouse"],
  });
  const sameGroup = makeFile("[LoliHouse] Frieren - 01 [CHS].ass", {
    episode: "1",
    groups: ["LoliHouse"],
  });
  const otherGroup = makeFile("[ANi] Frieren - 01 [CHS].ass", {
    episode: "1",
    groups: ["ANi"],
  });
  const otherGroupHant = makeFile("[ANi] Frieren - 01 [BIG5].ass", {
    episode: "1",
    groups: ["ANi"],
  });
  const wrongEpisode = makeFile("[LoliHouse] Frieren - 02 [CHS].ass", {
    episode: "2",
    groups: ["LoliHouse"],
  });
  const special = makeFile("[LoliHouse] Frieren - SP01 [CHS].ass", {
    episode: "1",
    groups: ["LoliHouse"],
  });
  const files = [sameGroup, otherGroup, otherGroupHant, wrongEpisode, special];

  it("keeps wrong episodes/SP for the show-all list but marks them as non-current", () => {
    const tracks = buildSubtitleTracks(files, video, createDefaultSubtitlePreference(), {
      singleEpisode: false,
    });
    const ids = tracks.map((track) => track.id);
    expect(ids).toContain("external:0");
    expect(ids).toContain("external:1");
    expect(ids).toContain("external:3");
    expect(ids).toContain("external:4");
    expect(tracks.find((track) => track.id === "external:3")?.matchesCurrentEpisode).toBe(
      false,
    );
    expect(tracks.find((track) => track.id === "external:4")?.matchesCurrentEpisode).toBe(
      false,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("prefers the same release group by default", () => {
    const tracks = buildSubtitleTracks(files, video, createDefaultSubtitlePreference(), {
      singleEpisode: false,
    });
    const result = selectAutoSubtitle({
      video,
      tracks,
      preference: createDefaultSubtitlePreference(),
      singleEpisode: false,
    });
    expect(result.track?.name).toBe(sameGroup.name);
    expect(result.track?.sameGroup).toBe(true);
    expect(result.reason).toContain("同组");
  });

  it("honours a traditional-Chinese preference", () => {
    const preference = {
      ...createDefaultSubtitlePreference(),
      language: "zh-Hant" as const,
    };
    const tracks = buildSubtitleTracks(files, video, preference, {
      singleEpisode: false,
    });
    const result = selectAutoSubtitle({
      video,
      tracks,
      preference,
      singleEpisode: false,
    });
    expect(result.track?.name).toBe(otherGroupHant.name);
  });

  it("still selects the best other-group track when no same group exists", () => {
    const tracks = buildSubtitleTracks(
      [otherGroup, otherGroupHant],
      video,
      createDefaultSubtitlePreference(),
      { singleEpisode: false },
    );
    const result = selectAutoSubtitle({
      video,
      tracks,
      preference: createDefaultSubtitlePreference(),
      singleEpisode: false,
    });
    expect(result.track?.name).toBe(otherGroup.name);
    expect(result.reason).toContain("不同组");
  });

  it("supports single-episode movie subtitles without an episode number", () => {
    const movieVideo = makeFile("[LoliHouse] Movie [1080p].mkv", {
      episode: "1",
      groups: ["LoliHouse"],
    });
    const movieSub = makeFile("[LoliHouse] Movie [CHS].ass", {
      groups: ["LoliHouse"],
    });
    const tracks = buildSubtitleTracks(
      [movieSub],
      movieVideo,
      createDefaultSubtitlePreference(),
      { singleEpisode: true },
    );
    const result = selectAutoSubtitle({
      video: movieVideo,
      tracks,
      preference: createDefaultSubtitlePreference(),
      singleEpisode: true,
    });
    expect(result.track?.name).toBe(movieSub.name);
  });

  it("does not mix SP into a regular episode", () => {
    const tracks = buildSubtitleTracks([special], video, createDefaultSubtitlePreference(), {
      singleEpisode: false,
    });
    expect(tracks.every((track) => track.matchesCurrentEpisode === false)).toBe(true);
  });

  it("allows manual show-all selection", () => {
    const track = buildSubtitleTracks([wrongEpisode], video, createDefaultSubtitlePreference(), {
      singleEpisode: false,
    })[0];
    expect(isTrackForVideo(track, video, { singleEpisode: false })).toBe(false);
    expect(isTrackForVideo(track, video, { singleEpisode: false, showAll: true })).toBe(true);
  });
});

describe("cleanSubtitleDisplayName", () => {
  it("drops group/language/format noise", () => {
    expect(
      cleanSubtitleDisplayName("[LoliHouse] Frieren - 01 [CHS].ass"),
    ).toBe("Frieren - 01");
  });

  it("keeps a readable fallback for empty results", () => {
    expect(cleanSubtitleDisplayName("[CHS].ass")).toBe("[CHS]");
  });

  it("keeps non-tag bracket labels so same-language rows stay distinguishable", () => {
    expect(
      cleanSubtitleDisplayName("[LoliHouse] Subtitle Test - 01 [Missing].ass"),
    ).toContain("[Missing]");
  });
});
