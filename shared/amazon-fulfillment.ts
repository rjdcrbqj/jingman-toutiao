export function matchesFulfillment(value: unknown, selected: string) {
  if (typeof value !== "string") return false
  const raw = value.trim().toLowerCase()
  if (raw === "亚马逊自营") return selected === "amz"
  const channel = /^(fba|fbm|amz)(?:\s*卖家\s*[:：]\s*[1-9]\d*)?$/.exec(raw)?.[1]
  return channel === selected
}
