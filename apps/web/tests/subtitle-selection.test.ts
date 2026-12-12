import { describe, expect, it } from "vitest";
import type { AnimeFileItem, FileParseResult } from "@lavaanime/shared";
import {
  buildSubtitleTracks,
  cleanSubtitleDisplayName,
  detectSubtitleLanguage,
  extractEpisodeNumbers,
  extractGroupKeys,
  isSpecialFile,
  isTrackForVideo,
  matchSubtitleToVideo,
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
    [
      "[Nix-Raws] Kusuriya no Hitorigoto S01E56 [CR WEB-DL 1080p AVC AAC][SC_TC].2.chi.Chinese Simplified.srt",
      "zh-Hans",
    ],
    [
      "[Nix-Raws] Kusuriya no Hitorigoto S01E56 [CR WEB-DL 1080p AVC AAC][SC_TC].3.chi.Chinese Traditional.srt",
      "zh-Hant",
    ],
    [
      "[LoliHouse] Kusuriya no Hitorigoto - 56 [简繁日内封].2.chi.简体中文.ass",
      "zh-Hans",
    ],
    [
      "[LoliHouse] Kusuriya no Hitorigoto - 56 [简繁日内封].3.chi.繁体中文.ass",
      "zh-Hant",
    ],
    ["[Group] Anime - 01 [SC_TC].ass", "zh-Hans-Hant"],
    ["[Group] Anime - 01 [简繁日].ass", "zh-Hans-Hant-JP"],
    ["[Group] Anime - 01.sc.ass", "zh-Hans"],
    ["[Group] Anime - 01.tc.ass", "zh-Hant"],
    ["[Group] Anime - 01.chi.Chinese Simplified & Japanese.srt", "zh-Hans-JP"],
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

describe("episode matching with season offsets", () => {
  const preference = createDefaultSubtitlePreference();

  function trackFor(
    video: AnimeFileItem,
    subtitle: AnimeFileItem,
    episodeStart: number | null,
  ) {
    return buildSubtitleTracks([subtitle], video, preference, {
      singleEpisode: false,
      episodeStart,
    })[0];
  }

  it("matches absolute video 49 with season-relative subtitle 01 when episode_start=49", () => {
    const video = makeFile("[ANi] Kusuriya no Hitorigoto - 49 [1080p].mkv", {
      episode: "49",
      groups: ["ANi"],
    });
    const subtitle = makeFile("[ANi] Kusuriya no Hitorigoto - 01 [CHS].ass", {
      episode: "1",
      groups: ["ANi"],
    });
    const track = trackFor(video, subtitle, 49);
    expect(track.matchKind).toBe("offset");
    expect(track.matchesCurrentEpisode).toBe(true);

    const selection = selectAutoSubtitle({
      video,
      tracks: [track],
      preference,
      singleEpisode: false,
      episodeStart: 49,
    });
    expect(selection.track?.name).toBe(subtitle.name);
    expect(selection.reason).not.toContain("可能不是本话");
  });

  it("matches season-relative video 01 with absolute subtitle 49 when episode_start=49", () => {
    const video = makeFile("[ANi] Kusuriya no Hitorigoto - 01 [1080p].mkv", {
      episode: "1",
    });
    const subtitle = makeFile("[ANi] Kusuriya no Hitorigoto - 49 [CHS].ass", {
      episode: "49",
    });
    expect(trackFor(video, subtitle, 49).matchKind).toBe("offset");
  });

  it("matches 25 <-> 1 on both directions when episode_start=25", () => {
    const absoluteVideo = makeFile("[VARYG] Ranma - 25 [1080p].mkv", {
      episode: "25",
    });
    const relativeSubtitle = makeFile("[VARYG] Ranma - 01 [CHS].ass", {
      episode: "1",
    });
    expect(trackFor(absoluteVideo, relativeSubtitle, 25).matchKind).toBe(
      "offset",
    );

    const relativeVideo = makeFile("[VARYG] Ranma - 01 [1080p].mkv", {
      episode: "1",
    });
    const absoluteSubtitle = makeFile("[VARYG] Ranma - 25 [CHS].ass", {
      episode: "25",
    });
    expect(trackFor(relativeVideo, absoluteSubtitle, 25).matchKind).toBe(
      "offset",
    );
  });

  it("does not offset-match a different episode", () => {
    const video = makeFile("[ANi] Kusuriya no Hitorigoto - 53 [1080p].mkv", {
      episode: "53",
    });
    const wrong = makeFile("[ANi] Kusuriya no Hitorigoto - 02 [CHS].ass", {
      episode: "2",
    });
    expect(trackFor(video, wrong, 49).matchesCurrentEpisode).toBe(false);
    expect(isTrackForVideo(trackFor(video, wrong, 49), video, {
      singleEpisode: false,
      episodeStart: 49,
    })).toBe(false);
  });

  it("falls back to a strong filename stem match when parsed episodes differ", () => {
    const video = makeFile("[VARYG] Ranma [1080p].mkv", {
      episode: "39",
    });
    // 模拟跨组/解析差异：集号不同，但去掉组名与语言标签后主干一致。
    const subtitle = makeFile("[VARYG] Ranma.chi.srt", {
      episode: "1",
    });
    expect(trackFor(video, subtitle, null).matchKind).toBe("stem");
  });

  it("extracts point-separated episode numbers that the parser misses", () => {
    expect(
      matchSubtitleToVideo(
        {
          id: "external:0",
          source: "external",
          name: "[VARYG] Ranma 39.chi.srt",
          displayName: "Ranma 39",
          language: "zh",
          languageLabel: "中文",
          format: "srt",
          episode: undefined,
        },
        makeFile("[VARYG] Ranma 39 [1080p].mkv", { episode: "39" }),
        { singleEpisode: false },
      ),
    ).toBe("exact");
    expect(extractEpisodeNumbers("[VARYG] Ranma 39.chi.srt").numbers).toContain(
      39,
    );
  });

  it("keeps dual-number subtitles such as 05_53 aligned", () => {
    const absoluteVideo = makeFile("[ANi] Kusuriya no Hitorigoto - 53 [1080p].mkv", {
      episode: "53",
    });
    const dualSubtitle = makeFile(
      "[ANi] Kusuriya no Hitorigoto [05_53][CHS].ass",
      { episode: "5" },
    );
    expect(trackFor(absoluteVideo, dualSubtitle, 49).matchKind).toBe("exact");

    const relativeVideo = makeFile("[ANi] Kusuriya no Hitorigoto - 05 [1080p].mkv", {
      episode: "5",
    });
    const dualAbsolute = makeFile(
      "[ANi] Kusuriya no Hitorigoto [05_53][CHS].ass",
      { episode: "53" },
    );
    expect(trackFor(relativeVideo, dualAbsolute, 49).matchKind).toBe("exact");
  });

  it("handles SxxExx and v2 suffixes", () => {
    const video = makeFile("[ANi] Kusuriya no Hitorigoto - 49 [1080p].mkv", {
      episode: "49",
    });
    const seasonSubtitle = makeFile(
      "[ANi] Kusuriya no Hitorigoto S03E01 [CHS].ass",
      { episode: "1" },
    );
    expect(trackFor(video, seasonSubtitle, 49).matchKind).toBe("offset");

    const versioned = makeFile(
      "[ANi] Kusuriya no Hitorigoto - 01v2 [CHS].ass",
      { episode: "1" },
    );
    expect(trackFor(video, versioned, 49).matchKind).toBe("offset");
    expect(extractEpisodeNumbers("[ANi] Anime - 01v2 [CHS].ass").numbers).toEqual(
      [1],
    );
  });

  it("never mixes SP/OVA/NCOP into a regular episode", () => {
    const video = makeFile("[ANi] Kusuriya no Hitorigoto - 49 [1080p].mkv", {
      episode: "49",
    });
    const special = makeFile("[ANi] Kusuriya no Hitorigoto - SP01 [CHS].ass", {
      episode: "1",
    });
    expect(trackFor(video, special, 49).matchesCurrentEpisode).toBe(false);
  });

  it("never mixes a regular episode subtitle into a special video", () => {
    const specialVideo = makeFile(
      "[ANi] Kusuriya no Hitorigoto - SP01 [1080p].mkv",
      { episode: "1" },
    );
    const regular = makeFile("[ANi] Kusuriya no Hitorigoto - 01 [CHS].ass", {
      episode: "1",
    });
    expect(trackFor(specialVideo, regular, null).matchesCurrentEpisode).toBe(
      false,
    );
  });

  it("normalizes numeric episode strings such as 01 and 1", () => {
    const video = makeFile("[G] Anime - 1 [1080p].mkv", { episode: "1" });
    const subtitle = makeFile("[G] Anime - 01 [CHS].ass", { episode: "01" });
    expect(trackFor(video, subtitle, null).matchKind).toBe("exact");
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
