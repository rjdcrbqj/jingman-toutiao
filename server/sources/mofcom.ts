import { myFetch } from "../utils/fetch"
import { parseMofcom } from "../utils/crossborder"

export default defineSource(async () => parseMofcom(await myFetch<string, "text">("https://www.mofcom.gov.cn/zcfb/index.html", { responseType: "text", timeout: 12000, retry: 0 })))
