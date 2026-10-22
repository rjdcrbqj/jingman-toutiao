import { myFetch } from "../utils/fetch"
import { parseIkjzd } from "../utils/crossborder"

export default defineSource(async () => parseIkjzd(await myFetch<string, "text">("https://www.ikjzd.com/", { responseType: "text", timeout: 12000, retry: 0 })))
