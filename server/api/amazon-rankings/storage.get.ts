import limits from "@shared/amazon-rankings-storage.json"
import { createError, defineEventHandler, setHeader } from "h3"

export default defineEventHandler(async (event) => {
  const database = useDatabase()
  const instance = await database.getInstance()
  let usedBytes: number | undefined

  if (instance && typeof instance === "object" && "batch" in instance) {
    const result = await database.prepare("SELECT 1").run() as { meta?: { size_after?: number } }
    usedBytes = result.meta?.size_after
  } else {
    const result = await database.prepare("SELECT (SELECT page_count FROM pragma_page_count) * (SELECT page_size FROM pragma_page_size) AS bytes").get() as { bytes?: number } | undefined
    usedBytes = result?.bytes
  }

  if (usedBytes === undefined || !Number.isFinite(usedBytes) || usedBytes < 0) {
    throw createError({ statusCode: 503, message: "暂时无法读取榜单存储容量" })
  }
  setHeader(event, "Cache-Control", "no-store")
  return {
    usedBytes,
    ...limits,
    warning: usedBytes * 100 >= limits.limitBytes * limits.warningPercent,
  }
})
