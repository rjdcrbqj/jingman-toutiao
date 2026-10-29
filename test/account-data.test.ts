import { describe, expect, it } from "vitest"
import { validatePreferencesPatch, validateReadingInput } from "../shared/account"

const validReading = { requestId: "request-0001", historyVersion: 0, sourceId: "nowcoder", title: "新闻", url: "https://example.com/news" }

describe("account input boundaries", () => {
  it("accepts explicit preference patches without adding default fields", () => {
    expect(validatePreferencesPatch({ theme: "auto" })).toEqual({ theme: "auto" })
    expect(validatePreferencesPatch({ focus: ["nowcoder", "chongbuluo-hot"], column: "focus" })).toEqual({ focus: ["nowcoder", "chongbuluo-hot"], column: "focus" })
  })

  it.each([null, [], "dark", { userId: "other" }, { theme: "black" }, { theme: null }, { focus: ["missing"] }, { focus: ["__proto__"] }, { focus: ["nowcoder", "nowcoder"] }, { focus: Array.from({ length: 501 }, () => "nowcoder") }, { column: "missing" }, { column: "constructor" }])("rejects malformed or oversized preferences: %j", (input) => {
    expect(() => validatePreferencesPatch(input)).toThrow()
  })

  it("accepts valid reading input and preserves the original URL", () => {
    expect(validateReadingInput(validReading)).toEqual(validReading)
  })

  it.each([
    { sourceId: "missing" },
    { sourceId: "toString" },
    { url: "javascript:alert(1)" },
    { url: "file:///secret" },
    { url: "//example.com" },
    { url: "https://name:secret@example.com" },
    { url: `https://example.com/${"x".repeat(2048)}` },
    { title: "x".repeat(501) },
    { title: " " },
    { requestId: "" },
    { requestId: "x".repeat(129) },
    { requestId: "bad request!" },
    { historyVersion: -1 },
    { historyVersion: 0.5 },
    { historyVersion: Number.MAX_SAFE_INTEGER + 1 },
    { accountId: "other-account" },
  ])("rejects unsafe reading input: %j", (patch) => {
    expect(() => validateReadingInput({ ...validReading, ...patch })).toThrow()
  })
})
