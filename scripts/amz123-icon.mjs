import { Buffer } from "node:buffer"
import { readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(import.meta.url)
const sharpFolder = readdirSync(join(root, "node_modules/.pnpm")).find(name => name.startsWith("sharp@"))
const sharp = require(join(root, "node_modules/.pnpm", sharpFolder, "node_modules/sharp"))
const svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"128\" height=\"128\"><rect width=\"128\" height=\"128\" rx=\"27\" fill=\"#2456df\"/><g fill=\"white\" text-anchor=\"middle\" font-family=\"Arial,sans-serif\" font-weight=\"bold\"><text x=\"64\" y=\"62\" font-size=\"38\">AMZ</text><text x=\"64\" y=\"98\" font-size=\"32\">123</text></g></svg>"
await sharp(Buffer.from(svg)).png().toFile(join(root, "public/icons/amz123.png"))
