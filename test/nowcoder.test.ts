import { describe, expect, it, vi } from "vitest"
import { myFetch } from "../server/utils/fetch"
import getNowcoder from "../server/sources/nowcoder"

vi.mock("../server/utils/fetch", () => ({ myFetch: vi.fn() }))

describe("牛客来源兼容性", () => {
  it("保留可访问的内容，忽略不认识的条目类型", async () => {
    vi.mocked(myFetch).mockResolvedValueOnce({ data: { result: [
      { id: "1", uuid: "abc", type: 74, title: "动态" },
      { id: "2", uuid: "def", type: 0, title: "讨论" },
      { id: "3", uuid: "ghi", type: 999, title: "未知类型" },
    ] } })
    const result = await getNowcoder()
    expect(result).toEqual([
      { id: "abc", title: "动态", url: "https://www.nowcoder.com/feed/main/detail/abc" },
      { id: "2", title: "讨论", url: "https://www.nowcoder.com/discuss/2" },
    ])
  })
})
