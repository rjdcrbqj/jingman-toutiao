/** Release orchestration; network/command boundaries are provided by the local adapter. */
export async function releasePipeline(a, { mode, sha }) {
  if (!["preview", "publish"].includes(mode)) throw new Error("未知操作")
  const before = await a.current()
  const result = { sha, previous: before.id, status: "checking" }
  let publishing = false
  try {
    await a.check()
    await a.build()
    await a.backup()
    result.preview = await a.preview()
    await a.smoke(result.preview)
    result.status = "preview-passed"
    if (mode === "publish") {
      result.database = await a.database()
      if ((await a.current()).id !== before.id) throw new Error("正式站已有其他更新，请重新预览后发布")
      publishing = true
      result.production = await a.publish()
      await a.smoke(result.production)
      result.status = "published"
    }
  } catch (error) {
    result.status = "failed"
    result.error = error.message
    if (publishing) {
      try {
        const active = await a.current()
        if (active.id !== before.id && active.sha === sha) {
          await a.rollback(before.id)
          result.status = "rolled-back"
        }
      } catch {
        result.status = "rollback-failed"
        result.error += "；恢复失败，请打开Cloudflare恢复上一部署"
      }
    }
    await a.record(result)
    throw new Error(result.error)
  }
  await a.record(result)
  return result
}

export function rollbackTarget(d, activeID, project) {
  if (!d || d.id === activeID || d.environment !== "production" || d.project_name !== project || d.latest_stage?.status !== "success")
    throw new Error("只能恢复同一项目中过去成功的正式部署")
  return d
}

export function isManagedProduction(d, baselineID) {
  const metadata = d.deployment_trigger?.metadata
  return d.environment === "production" && d.latest_stage?.status === "success"
    && (d.id === baselineID || (!!metadata?.commit_hash && metadata.commit_message === `Jingman release ${metadata.commit_hash.slice(0, 8)}`))
}

export function safeTrackedPaths(paths) {
  for (const file of paths) {
    if (/(?:^|\/)(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|wrangler\.toml|\.superpowers|secrets?|credentials?|backups?)(?:\/|$)/i.test(file) || /\.(?:pem|key|p12|pfx)$/i.test(file) || (/\.sql$/i.test(file) && !/^migrations\/[\w-]+\.sql$/.test(file)))
      throw new Error(`备份已停止：Git跟踪了私密或数据库文件 ${file}`)
  }
}
