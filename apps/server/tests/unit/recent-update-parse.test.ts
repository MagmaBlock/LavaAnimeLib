import { describe, expect, it } from "vitest";
import parseFileName from "anime-file-parser";
import type { FileParseResult } from "@lavaanime/shared";
import {
  isCollectionFileName,
  isSpecialFile,
  parseRecentFileName,
} from "../../services/v2/anime/recent-update-parse.js";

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

  it("双编号保留解析器输出的 A/B 顺序，交由集数规则判断", () => {
    expect(
      parseRecentFileName(
        "[Kusuriya no Hitorigoto S3][05_53][1080p].mkv"
      )!.episode
    ).toBe("5/53");
    expect(
      parseRecentFileName(
        "[Kusuriya no Hitorigoto S3][07_55][1080p].mkv"
      )!.episode
    ).toBe("7/55");
  });

  it("空文件名或无法解析时返回 null", () => {
    expect(parseRecentFileName("")).toBeNull();
  });
});

const BATCH_FOLDER =
  "[亿次研同好会&三明治摆烂组] 日本三国 [01-12 修正合集][简日内嵌][WebRip H264 8bit 1080P AAC]";

function nipponSangokuName(episode: number): string {
  const ep = String(episode).padStart(2, "0");
  return `[Billion Meta Lab&smzase] Nippon Sangoku - S01E${ep} - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`;
}

describe("合集目录与特典目录判定", () => {
  it.each(Array.from({ length: 12 }, (_, index) => index + 1))(
    "生产样本 合集子目录内 S01E%02d 仍解析为正片单集",
    (episode) => {
      const name = nipponSangokuName(episode);
      const relativePath = `${BATCH_FOLDER}/${name}`;

      expect(isSpecialFile(name, relativePath)).toBe(false);
      expect(isCollectionFileName(name)).toBe(false);

      const result = parseRecentFileName(name)!;
      expect(result.episode).toBe(String(episode));
      expect(result.animeTitle).toBe("Nippon Sangoku");
      expect(result.groups.map((group) => group.result)).toEqual([
        "亿次研同好会",
        "smzase",
      ]);
    },
  );

  it.each([
    ["SP/01.mp4", "01.mp4"],
    ["OVA/01.mp4", "01.mp4"],
    ["Specials/E01.mp4", "E01.mp4"],
    ["特典/01.mp4", "01.mp4"],
    ["映像特典/01.mp4", "01.mp4"],
    ["NCOP/01.mp4", "01.mp4"],
    ["NCED/01.mp4", "01.mp4"],
    ["PV/01.mp4", "01.mp4"],
    ["CM/01.mp4", "01.mp4"],
    ["Extras/01.mp4", "01.mp4"],
    ["Bonus/01.mp4", "01.mp4"],
    ["Menu/01.mp4", "01.mp4"],
    ["Scan/01.mp4", "01.mp4"],
    ["CD/01.mp4", "01.mp4"],
    ["Fonts/01.mp4", "01.mp4"],
    ["Preview/01.mp4", "01.mp4"],
    ["Trailer/01.mp4", "01.mp4"],
  ])("真正特典目录仍被拦截：%s", (relativePath, name) => {
    expect(isSpecialFile(name, relativePath)).toBe(true);
  });

  it.each([
    "SP01.mp4",
    "[Sakurato] 测试番剧A - SP01.mkv",
    "[ANi] 黑色五葉草 Season 2 SP01 [1080P].mp4",
    "[Group] Anime OVA.mkv",
    "[Group] Anime - NCOP01.mkv",
    "[Group] Anime PV01.mp4",
    "[Group] Anime [Batch].mkv",
    "[Group] Anime Complete.mp4",
    "[Group] Anime 特典.mkv",
  ])("文件名特典/合集标记仍被拦截：%s", (name) => {
    expect(isSpecialFile(name, name)).toBe(true);
  });

  it("单文件合集/全集不会被错误赋予单集号", () => {
    for (const name of [
      "日本三国 [01-12 修正合集].mp4",
      "日本三国 01-12 合集.mp4",
      "日本三国 [01~12 修正合集].mp4",
      "日本三国 全集.mp4",
      "[Sakurato] 测试番剧A 01-12 合集.mkv",
    ]) {
      expect(isCollectionFileName(name)).toBe(true);
      expect(isSpecialFile(name, name)).toBe(true);
      expect(parseRecentFileName(name)!.episode).toBeUndefined();
    }
  });

  it("名称带合集/全集但存在明确单集号时仍按单集处理", () => {
    for (const [name, episode] of [
      ["[Group] Anime 第5话 合集.mp4", "5"],
      ["[Group] Anime - 05 合集.mp4", "5"],
      ["[Group] Anime S01E05 [合集].mp4", "5"],
      ["[Group] Anime [05] 全集.mp4", "5"],
    ] as const) {
      expect(isCollectionFileName(name)).toBe(false);
      expect(isSpecialFile(name, name)).toBe(false);
      expect(parseRecentFileName(name)!.episode).toBe(episode);
    }
  });

  it("整季打包目录（合集/全集/Batch）不再拦截逐集正片", () => {
    const cases: Array<[string, string]> = [
      [
        `${BATCH_FOLDER}/[Billion Meta Lab&smzase] Nippon Sangoku - S01E01 - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`,
        "[Billion Meta Lab&smzase] Nippon Sangoku - S01E01 - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4",
      ],
      ["[Group] Anime 全集/01.mp4", "01.mp4"],
      ["[Group] Anime [Batch]/[Group] Anime - 01.mkv", "[Group] Anime - 01.mkv"],
      ["[Group] Anime Complete/第一话.mp4", "第一话.mp4"],
    ];
    for (const [relativePath, name] of cases) {
      expect(isSpecialFile(name, relativePath)).toBe(false);
    }
  });
});
