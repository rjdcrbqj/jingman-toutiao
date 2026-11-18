export interface ProfitInputs {
  price: number
  shipping: number
  units: number
  returns: number
  exchange: number
  purchase: number
  inbound: number
  other: number
  commission: number
  advertising: number
  promotion: number
  external: number
  returnCost: number
}

export function calculateProfit(input: ProfitInputs, delivery: number, storage: number) {
  const order = input.price + input.shipping
  const kept = input.units - input.returns
  const revenue = kept * order
  const costs = input.units * ((input.purchase + input.inbound + input.other) / input.exchange + delivery + storage)
    + revenue * input.commission / 100
    + input.units * input.price * (input.advertising + input.promotion + input.external) / 100
    + input.returns * input.returnCost
  const profit = revenue - costs
  return { revenue, costs, profit, perUnit: profit / input.units, margin: revenue > 0 ? profit / revenue : null, roi: costs > 0 ? profit / costs : null }
}
