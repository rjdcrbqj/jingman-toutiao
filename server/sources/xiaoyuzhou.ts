import { myFetch } from "../utils/fetch"
import { loadPodcastItems } from "../utils/xiaoyuzhou"

const fetchPage = (url: string) => myFetch<string, "text">(url, { responseType: "text", retry: 1 })

export default defineSource({
  "xiaoyuzhou-ai": () => loadPodcastItems(["60502e253c92d4f62c2a9577", "5e5c52c9418a84a04625e6cc"], fetchPage, fetchPage),
  "xiaoyuzhou-crossborder": () => loadPodcastItems(["64ad2a1626450370dc9ccf5a"], fetchPage, fetchPage),
})
