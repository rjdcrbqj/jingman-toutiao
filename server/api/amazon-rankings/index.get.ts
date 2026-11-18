import { createError, defineEventHandler, getQuery, setHeader } from "h3"

interface Snapshot {
  id: string
  day: string
  collected: string
  best_count: number
  new_count: number
  issues: number
  best_name: string
  new_name: string
}

interface Chunk {
  part: number
  data: number[] | ArrayBuffer
}

export default defineEventHandler(async (event) => {
  const { id, file } = getQuery(event)
  const db = useDatabase()
  if (id === undefined && file === undefined) {
    setHeader(event, "Cache-Control", "no-store")
    const snapshots = await db.prepare(
      "SELECT * FROM amazon_rankings_snapshots WHERE id = (SELECT s2.id FROM amazon_rankings_snapshots s2 WHERE s2.day = amazon_rankings_snapshots.day ORDER BY s2.collected DESC, s2.id DESC LIMIT 1) ORDER BY day DESC",
    ).all() as Snapshot[]
    return snapshots
  }

  if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id)
    || (file !== "best.json" && file !== "new.json" && file !== "best.xlsx" && file !== "new.xlsx")) {
    throw createError({ statusCode: 400, message: "榜单参数无效" })
  }

  const snapshot = await db.prepare("SELECT * FROM amazon_rankings_snapshots WHERE id = ?").get(id) as Snapshot | undefined
  const size = await db.prepare("SELECT COUNT(*) AS parts, SUM(length(data)) AS bytes FROM amazon_rankings_parts WHERE snapshot = ? AND name = ?").get(id, file) as { parts: number, bytes: number } | undefined
  if (!snapshot || !size?.parts) throw createError({ statusCode: 404, message: "榜单文件不存在" })

  const workbook = file.endsWith(".xlsx")
  setHeader(event, "Content-Type", workbook ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/gzip")
  setHeader(event, "Content-Length", size.bytes)
  setHeader(event, "Cache-Control", "public, max-age=3600")
  if (workbook) {
    const name = file === "best.xlsx" ? snapshot.best_name : snapshot.new_name
    setHeader(event, "Content-Disposition", `attachment; filename="amazon-${file}"; filename*=UTF-8''${encodeURIComponent(name)}`)
  }

  let cursor = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunks = await db.prepare(
        "SELECT part, data FROM amazon_rankings_parts WHERE snapshot = ? AND name = ? AND part >= ? ORDER BY part LIMIT 18",
      ).all(id, file, cursor) as Chunk[]
      if (!chunks.length) throw new Error("榜单文件不完整")
      for (const chunk of chunks) {
        if (chunk.part !== cursor) throw new Error("榜单文件排序错误")
        const bytes = chunk.data instanceof ArrayBuffer ? new Uint8Array(chunk.data) : Uint8Array.from(chunk.data)
        controller.enqueue(bytes)
        cursor++
      }
      if (cursor === size.parts) controller.close()
    },
  })
})
