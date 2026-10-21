export interface TopicJob<T> {
  key: string
  run: (signal: AbortSignal) => Promise<T>
}
export type TopicJobResult<T> = { key: string, status: "success", value: T } | { key: string, status: "error", message: string }
export async function runTopicJobs<T>(jobs: TopicJob<T>[], signal: AbortSignal, emit: (result: TopicJobResult<T>) => void): Promise<void> {
  for (let offset = 0; offset < jobs.length && !signal.aborted; offset += 4) {
    let cursor = offset
    const end = Math.min(jobs.length, offset + 4)
    const worker = async () => {
      while (cursor < end && !signal.aborted) {
        const job = jobs[cursor++]
        try {
          const value = await job.run(signal)
          if (!signal.aborted) emit({ key: job.key, status: "success", value })
        } catch (error) {
          if (!signal.aborted) emit({ key: job.key, status: "error", message: error instanceof Error ? error.message : "暂不可用" })
        }
      }
    }
    await Promise.all([worker(), worker()])
  }
}
