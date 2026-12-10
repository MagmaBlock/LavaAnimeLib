import { describe, expect, it } from "vitest";
import parseFileName from "anime-file-parser";
import type { FileParseResult } from "@lavaanime/shared";
import { parseRecentFile, parseRecentFileName } from "../../services/v2/anime/recent-update-parse.js";

interface Case {
  name: string;
  episode?: string;
  title: string | null;
  groups?: string[];
}

const CASES: Case[] = [
  {
    name: "[ANi] 黑色五葉草 Season 2 - 171 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
    episode: "171",
    title: "黑色五葉草 Season 2",
    groups: ["ANi"],
  },
  {
    name: "[ANi] 黑色五葉草 Season 2 - 180 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
    episode: "180",
    title: "黑色五葉草 Season 2",
    groups: ["ANi"],
  },
  {
    name: "[Dynamis One] Black Clover 2nd Season - 175 (Baha 1920x1080 AVC AAC MP4) [CB0FAB90].mp4",
    episode: "175",
    title: "Black Clover 2nd Season",
    groups: ["Dynamis One"],
  },
  {
    name: "[Dynamis One] Black Clover 2nd Season - 178 (Baha 1920x1080 AVC AAC MP4) [CB0FAB90].mp4",
    episode: "178",
    title: "Black Clover 2nd Season",
    groups: ["Dynamis One"],
  },
  {
    name: "[LoliHouse] Ao no Hako - 34 [WebRip 1080p HEVC-10bit AAC ASSx2].mkv",
    episode: "34",
    title: "Ao no Hako",
    groups: ["LoliHouse 压制组"],
  },
  {
    name: "[Nix-Raws] Kusuriya no Hitorigoto S01E58 [CR WEB-DL 1080p AVC AAC][SC_TC].mkv",
    episode: "58",
    title: "Kusuriya no Hitorigoto",
    groups: ["Nix-Raws"],
  },
  {
    name: "[Studio GreenTea] Ao no Hako S2 [03][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv",
    episode: "3",
    title: "Ao no Hako S2",
    groups: ["Studio GreenTea"],
  },
  {
    name: "[Studio GreenTea] Kusuriya no Hitorigoto [52][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv",
    episode: "52",
    title: "Kusuriya no Hitorigoto",
    groups: ["Studio GreenTea"],
  },
  {
    name: "[Studio GreenTea] Kusuriya no Hitorigoto [53][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv",
    episode: "53",
    title: "Kusuriya no Hitorigoto",
    groups: ["Studio GreenTea"],
  },
  {
    name: "[Kusuriya no Hitorigoto S3][05_53][1080p][AVC AAC][CHT].mkv",
    episode: "53",
    title: "Kusuriya no Hitorigoto S3",
    groups: ["Kusuriya no Hitorigoto S3"],
  },
  {
    name: "[Kusuriya no Hitorigoto S3][07_55][1080p][AVC AAC][CHT].mkv",
    episode: "55",
    title: "Kusuriya no Hitorigoto S3",
    groups: ["Kusuriya no Hitorigoto S3"],
  },
  {
    name: "[ANi] Mushoku Tensei III - [12] [1080P][Baha].mp4",
    episode: "12",
    title: "Mushoku Tensei III",
    groups: ["ANi"],
  },
  {
    name: "[ANi] Mushoku Tensei S3 - [12] [1080P][Baha].mp4",
    episode: "12",
    title: "Mushoku Tensei S3",
    groups: ["ANi"],
  },
  {
    name: "【10月】与暗黑召唤师秘密恋爱中 10【完全无修版】.mkv",
    episode: "10",
    title: "与暗黑召唤师秘密恋爱中",
    groups: [],
  },
  {
    name: "[WMSUB][Detective Conan Movie 28][One-eyed Flashback][BDRip][GB][1080P].mp4",
    title: "Detective Conan Movie",
    groups: ["风车字幕组"],
  },
  {
    name: "[ANi] 黑色五葉草 Season 2 - 171.mkv",
    episode: "171",
    title: "黑色五葉草 Season 2",
    groups: ["ANi"],
  },
  {
    name: "[ANi] 黑色五葉草 Part 2 - 171.mkv",
    episode: "171",
    title: "黑色五葉草 Part 2",
    groups: ["ANi"],
  },
  {
    name: "[ANi] 黑色五葉草 第2季 - 171.mkv",
    episode: "171",
    title: "黑色五葉草 第2季",
    groups: ["ANi"],
  },
  {
    name: "[ANi] 黑色五葉草 II - 12.mkv",
    episode: "12",
    title: "黑色五葉草 II",
    groups: ["ANi"],
  },
];

describe("parseRecentFileName（近期更新文件名补丁）", () => {
  it.each(CASES)("$name", ({ name, episode, title, groups }) => {
    const result = parseRecentFileName(name)!;

    expect(result.episode).toBe(episode);
    expect(result.animeTitle).toBe(title);
    if (groups) {
      expect(result.groups.map((group) => group.result)).toEqual(groups);
    }
  });

  it("相近的正常文件名解析结果保持不变", () => {
    const names = [
      "[Sakurato] 测试番剧A - 01.mkv",
      "[LoliHouse] 测试番剧A - 01.mkv",
      "[ANi] 测试番剧A - 01 [1080P][Baha].mkv",
      "[ANi] 测试番剧A - SP01.mkv",
      "ep01.mkv",
      "[VCB-Studio] Koe no Katachi [Movie][BDRip 1080p HEVC].mkv",
    ];

    for (const name of names) {
      const raw = parseFileName(name) as FileParseResult;
      const patched = parseRecentFileName(name)!;

      expect(patched.episode ?? undefined).toBe(raw.episode ?? undefined);
      expect(patched.animeTitle).toBe(raw.animeTitle);
      expect(patched.groups).toEqual(raw.groups);
      expect(patched.videoQuality).toEqual(raw.videoQuality);
      expect(patched.videoSubtitle).toEqual(raw.videoSubtitle);
    }
  });

  it("相近写法的集数解析结果保持不变", () => {
    const cases: Array<[string, string]> = [
      ["[Kusuriya no Hitorigoto S3][05-53][1080p].mkv", "5-53"],
      ["[Kusuriya no Hitorigoto S3][05~53][1080p].mkv", "5"],
      ["[Kusuriya no Hitorigoto S3] #05-53 [1080p].mkv", "5"],
      ["[Kusuriya no Hitorigoto S3] - 05 [1080p].mkv", "5"],
      ["[Kusuriya no Hitorigoto S3][05][1080p].mkv", "5"],
    ];

    for (const [name, episode] of cases) {
      expect(parseRecentFileName(name)!.episode).toBe(episode);
    }
  });

  it("双编号不会返回带斜杠的集数", () => {
    const names = [
      "[Kusuriya no Hitorigoto S3][05_53][1080p].mkv",
      "[Kusuriya no Hitorigoto S3][07_55][1080p].mkv",
    ];

    for (const name of names) {
      const episode = parseRecentFileName(name)!.episode;
      expect(episode).toMatch(/^\d+$/);
      expect(episode).not.toContain("/");
    }
  });

  it("双编号会被标记为绝对集号，避免再次按季上推", () => {
    const parsed = parseRecentFile(
      "[Kusuriya no Hitorigoto S3][05_53][1080p].mkv"
    )!;

    expect(parsed.episodeIsAbsolute).toBe(true);
    expect(parsed.result.episode).toBe("53");
    expect(
      parseRecentFile("[Kusuriya no Hitorigoto S3][05][1080p].mkv")!
        .episodeIsAbsolute
    ).toBe(false);
  });

  it("空文件名或无法解析时返回 null", () => {
    expect(parseRecentFileName("")).toBeNull();
  });
});
