import { Buffer } from "node:buffer"
import { readFileSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(import.meta.url)
const sharpFolder = readdirSync(join(root, "node_modules/.pnpm")).find(name => name.startsWith("sharp@"))
if (!sharpFolder) throw new Error("项目依赖 sharp 尚未安装")
const sharp = require(join(root, "node_modules/.pnpm", sharpFolder, "node_modules/sharp"))
const logo = readFileSync(join(root, "public/icon.svg"), "utf8")
const path = logo.match(/<path[^>]+\/>/)[0]
for (const [size, name] of [[180, "apple-touch-icon.png"], [192, "pwa-192x192.png"], [512, "pwa-512x512.png"]]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="105" fill="#101417"/><svg x="136" y="116" width="240" height="280" viewBox="0 0 48 56">${path}</svg></svg>`
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(join(root, "public", name))
}
const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#101417"/><rect x="66" y="65" width="1068" height="500" rx="24" fill="#181e22" stroke="#293136"/><svg x="115" y="123" width="68" height="80" viewBox="0 0 48 56">${path}</svg><g font-family="Microsoft YaHei, PingFang SC, sans-serif"><text x="210" y="185" font-size="70" font-weight="700" fill="#eef1f3">京漫跨境沙龙</text><text x="115" y="295" font-size="36" fill="#9aa4ad">看见正在发生的事</text><path d="M115 340H1085" stroke="#293136"/><text x="115" y="405" font-size="26" fill="#ff7849">今日热点 · 实时快讯 · 科技 · 财经</text><text x="115" y="494" font-size="20" fill="#79848e">汇集各平台公开资讯，为你提供清晰便捷的阅读入口</text></g></svg>`
await sharp(Buffer.from(share)).png().toFile(join(root, "public/og-image.png"))
console.log("京漫跨境沙龙图标及分享图已生成")
