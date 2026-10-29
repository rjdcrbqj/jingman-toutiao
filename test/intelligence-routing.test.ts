import { afterEach, expect, it, vi } from "vitest"
import { freeModels, generateWithFallback } from "../server/intelligence-routing"

afterEach(() => vi.unstubAllGlobals())
const valid = () => new Response(JSON.stringify({ choices: [{ message: { content: "{\"items\":[]}" }, finish_reason: "stop" }] }))
it("falls through HTTP errors, malformed JSON and truncation to a valid free model", async () => {
  const mock = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 429 })).mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "bad" } }] }))).mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ finish_reason: "length" }] }))).mockResolvedValueOnce(valid())
  vi.stubGlobal("fetch", mock)
  const reserve = vi.fn(async () => true)
  const result = await generateWithFallback("test-secret", [], [], reserve)
  expect(result.items).toEqual([])
  expect(result.model).toBe(freeModels[3])
  expect(reserve).toHaveBeenCalledTimes(4)
  expect(mock.mock.calls.map(c => JSON.parse(c[1].body).model)).toEqual([...freeModels])
  expect(freeModels.every(m => m.endsWith(":free"))).toBe(true)
})
it.each([401, 402, 403])("does not retry shared credential/billing errors %s", async (status) => {
  const mock = vi.fn(async () => new Response("{}", { status }))
  vi.stubGlobal("fetch", mock)
  await expect(generateWithFallback("test-secret", [], [], async () => true)).rejects.toThrow()
  expect(mock).toHaveBeenCalledTimes(1)
})
it("stops at account-wide daily quota rather than cycling models", async () => {
  const mock = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Rate limit exceeded: free-models-per-day-high-balance" } }), { status: 429 }))
  vi.stubGlobal("fetch", mock)
  await expect(generateWithFallback("test-secret", [], [], async () => true)).rejects.toThrow()
  expect(mock).toHaveBeenCalledTimes(1)
})
it("respects the remaining global request budget during fallback", async () => {
  const mock = vi.fn(async () => new Response("busy", { status: 503 }))
  vi.stubGlobal("fetch", mock)
  const reserve = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
  await expect(generateWithFallback("test-secret", [], [], reserve)).rejects.toThrow()
  expect(mock).toHaveBeenCalledTimes(1)
})
it("falls through network timeout and stops once a valid response arrives", async () => {
  const mock = vi.fn().mockRejectedValueOnce(new DOMException("timeout", "TimeoutError")).mockResolvedValueOnce(valid())
  vi.stubGlobal("fetch", mock)
  expect((await generateWithFallback("test-secret", [], [], async () => true)).model).toBe(freeModels[1])
  expect(mock).toHaveBeenCalledTimes(2)
})
