export interface TopicJob<T> {
  key: string
  run: (signal: AbortSignal) => Promise<T>
}
export type TopicJobResult<T> = { key: string, status: "success", value: T } | { key: string, status: "error", message: string }
async function withDeadline<T>(job: TopicJob<T>, signal: AbortSignal): Promise<T> {
  const controller = new AbortController()
  let fail: (error: Error) => void = () => {}
  const stopped = new Promise<never>((_, reject) => {
    fail = reject
  })
  const abort = () => {
    fail(new Error("请求已停止"))
    controller.abort()
  }
  const timeout = setTimeout(() => {
    fail(new Error("该来源响应超时，请稍后重试"))
    controller.abort()
  }, 30000)
  signal.addEventListener("abort", abort, { once: true })
  if (signal.aborted) abort()
  try {
    return await Promise.race([job.run(controller.signal), stopped])
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener("abort", abort)
  }
}
export async function runTopicJobs<T>(jobs: TopicJob<T>[], signal: AbortSignal, emit: (result: TopicJobResult<T>) => void): Promise<void> {
  for (let offset = 0; offset < jobs.length && !signal.aborted; offset += 4) {
    let cursor = offset
    const end = Math.min(jobs.length, offset + 4)
    const worker = async () => {
      while (cursor < end && !signal.aborted) {
        const job = jobs[cursor++]
        try {
          const value = await withDeadline(job, signal)
          if (!signal.aborted) emit({ key: job.key, status: "success", value })
        } catch (error) {
          if (!signal.aborted) emit({ key: job.key, status: "error", message: error instanceof Error ? error.message : "暂不可用" })
        }
      }
    }
    await Promise.all([worker(), worker()])
  }
}
