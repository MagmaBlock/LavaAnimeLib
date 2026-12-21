import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockPost } = vi.hoisted(() => ({ mockPost: vi.fn() }));

vi.mock("../../common/api-clients/bangumi.js", () => ({
  bangumiAPI: { post: mockPost },
}));

import { searchBangumiSubjects } from "../../services/v2/bangumi/api.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("searchBangumiSubjects", () => {
  it("使用 POST /v0/search/subjects 并透传分页与过滤条件", async () => {
    mockPost.mockResolvedValueOnce({ data: { data: [], total: 0 } });
    const filter = {
      type: [2],
      air_date: [">=2027-01-01", "<2027-04-01"],
      nsfw: false,
    };
    const result = await searchBangumiSubjects({
      filter,
      limit: 50,
      offset: 100,
      sort: "rank",
    });
    expect(result).toEqual({ data: [], total: 0 });
    expect(mockPost).toHaveBeenCalledWith(
      "/v0/search/subjects",
      { keyword: "", sort: "rank", filter },
      { params: { limit: 50, offset: 100 } },
    );
  });

  it("默认关键词为空、排序为 rank，并支持自定义关键词", async () => {
    mockPost.mockResolvedValue({ data: [] });
    await searchBangumiSubjects({
      filter: { type: [2] },
      limit: 20,
      offset: 0,
      keyword: "新番",
      sort: "match",
    });
    expect(mockPost).toHaveBeenCalledWith(
      "/v0/search/subjects",
      { keyword: "新番", sort: "match", filter: { type: [2] } },
      { params: { limit: 20, offset: 0 } },
    );
  });

  it("上游错误向上抛出", async () => {
    mockPost.mockRejectedValueOnce(new Error("timeout"));
    await expect(
      searchBangumiSubjects({ filter: { type: [2] }, limit: 50, offset: 0 }),
    ).rejects.toThrow("timeout");
  });
});
