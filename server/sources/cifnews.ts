import { myFetch } from "../utils/fetch"
import { parseCifnews } from "../utils/crossborder"

export default defineSource(async () => parseCifnews(await myFetch<string, "text">("https://www.cifnews.com/", { responseType: "text", timeout: 12000, retry: 0 })))
