import { describe, expect, it } from "vitest"
import { runTopicJobs } from "../shared/topic-jobs"

describe("主题后台队列", () => {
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
