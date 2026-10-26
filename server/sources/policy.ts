import { myFetch } from "../utils/fetch"
import { loadPolicyNews } from "../utils/policy"

export default defineSource(async () => loadPolicyNews((url, json) => json
  ? myFetch(url, { timeout: 12000, retry: 0 })
  : myFetch<string, "text">(url, { responseType: "text", timeout: 12000, retry: 0 })))
