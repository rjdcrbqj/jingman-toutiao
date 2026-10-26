import { myFetch } from "../utils/fetch"
import { parseDny123 } from "../utils/crossborder"

export default defineSource(async () => parseDny123(await myFetch<string, "text">("https://www.dny123.com/t", { responseType: "text", timeout: 12000, retry: 0 })))
