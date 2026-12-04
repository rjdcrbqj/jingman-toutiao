import process from "node:process"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright-core"

const [chromePath, entry] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: chromePath, headless: true })
try {
  const context = await browser.newContext({ locale: "en-US" })
  const page = await context.newPage()
  console.log(`Google Chrome ${browser.version()} · isolated ranking session`)
  globalThis.taskSpace = async () => ({
    spaceId: "chrome",
    page: () => page,
    newPage: () => context.newPage(),
    finish: async () => {},
  })
  await import(pathToFileURL(entry).href)
} finally {
  await browser.close()
}
