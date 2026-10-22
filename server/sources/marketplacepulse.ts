import { myFetch } from "../utils/fetch"
import { parseMarketplacePulse } from "../utils/crossborder"

export default defineSource(async () => parseMarketplacePulse(await myFetch<string, "text">("https://www.marketplacepulse.com/articles/recent.atom", { responseType: "text", timeout: 12000, retry: 0 })))
