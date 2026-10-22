import { describe, expect, it, vi } from "vitest"
import { runTopicJobs } from "../shared/topic-jobs"

describe("主题后台队列", () => {
  it("单来源永不返回时30秒内取消并继续后续批次，不拖住其他资讯", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const output: { key: string, status: string, message?: string }[] = []
    let sourceSignal: AbortSignal | undefined
    try {
      const task = runTopicJobs(Array.from({ length: 6 }, (_, i) => ({ key: String(i), run: async (signal: AbortSignal) => {
        if (i === 0) {
          sourceSignal = signal
          return await new Promise<number>(() => {})
        }
        return i
      } })), controller.signal, result => output.push(result))
      await vi.advanceTimersByTimeAsync(30001)
      expect(output.find(r => r.key === "0")).toMatchObject({ status: "error", message: expect.stringContaining("超时") })
      expect(output.some(r => r.key === "5" && r.status === "success")).toBe(true)
      expect(sourceSignal?.aborted).toBe(true)
      await task
    } finally {
      controller.abort()
      vi.useRealTimers()
    }
  })
  it("父主题取消时，即使来源忽略中止也立即结束队列，不发迟到结果", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const output: unknown[] = []
    let done = false
    try {
      const task = runTopicJobs([{ key: "stalled", run: async () => await new Promise<number>(() => {}) }], controller.signal, result => output.push(result)).then(() => {
        done = true
      })
      controller.abort()
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
      expect(output).toEqual([])
      await task
    } finally {
      vi.useRealTimers()
    }
  })
  it("最多两个并发，单平台失败仍完成其他平台", async () => {
    let running = 0
    let maximum = 0
    const output: string[] = []
    const jobs = Array.from({ length: 9 }, (_, i) => ({ key: String(i), run: async () => {
      running++
      maximum = Math.max(maximum, running)
      await new Promise(resolve => setTimeout(resolve, 1))
      running--
      if (i === 2) throw new Error("上游失败")
      return i
    } }))
    await runTopicJobs(jobs, new AbortController().signal, result => output.push(result.key + result.status))
    expect(maximum).toBe(2)
    expect(output).toHaveLength(9)
    expect(output).toContain("2error")
  })
  it("主题切换取消后不再启动队列或发出迟到结果", async () => {
    const controller = new AbortController()
    const output: unknown[] = []
    let started = 0
    await runTopicJobs(Array.from({ length: 8 }, (_, i) => ({ key: String(i), run: async () => {
      started++
      controller.abort()
      await Promise.resolve()
      return i
    } })), controller.signal, result => output.push(result))
    expect(started).toBe(1)
    expect(output).toEqual([])
  })
})
