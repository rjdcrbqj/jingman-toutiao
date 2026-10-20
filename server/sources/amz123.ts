import { myFetch } from "../utils/fetch"
import { parseAmz123Items } from "../utils/amz123"

export default defineSource(async () => {
  const html = await myFetch<string, "text">("https://www.amz123.com/kx", { responseType: "text" })
  return parseAmz123Items(html)
})
