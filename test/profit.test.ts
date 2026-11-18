import { expect, it } from "vitest"
import { calculateProfit } from "../shared/profit"

const inputs = {
  price: 20,
  shipping: 2,
  units: 10,
  returns: 2,
  exchange: 7,
  purchase: 28,
  inbound: 7,
  other: 0,
  commission: 10,
  advertising: 5,
  promotion: 0,
  external: 0,
  returnCost: 3,
}

it("compares fulfillment costs after refunds and converts per-unit CNY costs", () => {
  const standard = calculateProfit(inputs, 4, 1)
  const peak = calculateProfit(inputs, 4, 2)
  const merchant = calculateProfit(inputs, 6, 1)
  expect(standard.revenue).toBe(176)
  expect(standard.costs).toBeCloseTo(133.6)
  expect(standard.profit).toBeCloseTo(42.4)
  expect(standard.perUnit).toBeCloseTo(4.24)
  expect(standard.margin).toBeCloseTo(42.4 / 176)
  expect(standard.roi).toBeCloseTo(42.4 / 133.6)
  expect(peak.profit).toBeCloseTo(32.4)
  expect(merchant.profit).toBeCloseTo(22.4)
  expect(calculateProfit({ ...inputs, returns: 10 }, 4, 1).margin).toBeNull()
})
