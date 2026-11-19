import { expect, it } from "vitest"
import { matchesFulfillment } from "../shared/amazon-fulfillment"

it.each([
  ["FBA", "fba", true],
  ["FBA卖家: 2", "fba", true],
  ["FBM卖家: 1", "fbm", true],
  ["AMZ卖家: 3", "amz", true],
  ["亚马逊自营", "amz", true],
  ["AMZ卖家: 1", "fba", false],
  ["FBA卖家: 1", "fbm", false],
  ["FBM卖家: 0", "fbm", false],
  ["待核验 FBA", "fba", false],
  [null, "fba", false],
] as const)("配送原值 %s 在 %s 筛选下匹配为 %s", (value, filter, expected) => {
  expect(matchesFulfillment(value, filter)).toBe(expected)
})
