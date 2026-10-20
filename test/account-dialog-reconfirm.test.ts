import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { compileFunction } from "node:vm"
import { createElement } from "react"
import type { ReactElement, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { AccountClientController, AccountRequestError } from "../shared/account-client-state"
import type { AccountRequest } from "../shared/account-client-state"

const nativeRequire = createRequire(resolve("package.json"))
const source = readFileSync("src/components/account/index.tsx", "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
interface ElementProps {
  children?: ReactNode
  hidden?: boolean
  inert?: boolean
  className?: string
}
type Element = ReactElement<ElementProps>

function children(node: Element): Element[] {
  const value = node.props.children
  return (Array.isArray(value) ? value.flat(Infinity) : [value]).filter((child): child is Element => !!child && typeof child === "object" && "props" in child)
}
function descendants(node: Element): Element[] {
  return [node, ...children(node).flatMap(descendants)]
}
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}
async function harness() {
  let owner: string | null = "A"
  let dialog: "account" | null = "account"
  let hold: Promise<void> | undefined
  let fail = false
  let sends = 0
  const verified: unknown[] = []
  const request: AccountRequest = async <T>(path: string, options = {}) => {
    if (path === "/config") return { enabled: true, methods: { phone: true, wechat: false } } as T
    if (path === "/session") {
      if (hold) await hold
      if (fail) throw new Error("offline")
      if (!owner) throw new AccountRequestError(401)
      return { account: { id: owner, createdAt: 1 }, identities: [] } as T
    }
    if (path === "/preferences") return { version: 0, preferences: { focus: [], theme: "auto", column: "hottest" } } as T
    if (path === "/history") return { historyVersion: 0, entries: [] } as T
    if (path === "/phone/send") {
      sends++
      return { challengeId: "issued-challenge-A", retryAfter: 60 } as T
    }
    if (path === "/phone/verify") {
      verified.push((options as { body?: unknown }).body)
      return { ok: true } as T
    }
    if (path === "/logout") {
      owner = null
      return { ok: true } as T
    }
    throw new Error(`Unexpected request ${path}`)
  }
  const controller = new AccountClientController({ request, guest: { focus: [], theme: "dark", column: "hottest" } })
  await controller.initialize()
  // Only the context hook and leaf UI are replaced. AccountDialog/AccountStatus,
  // React hooks/rendering and every controller transition execute their real code.
  const ProfileMarker = () => createElement("form", { "data-retained-binding-form": "A" })
  const module: { AccountDialog?: () => Element | null } = {}
  const localRequire = (specifier: string) => {
    if (specifier === "~/hooks/useAccount") {
      return { useAccount: () => ({ ...controller.getSnapshot(), dialog, openDialog: () => {
        dialog = null
      }, retry: controller.retry }) }
    }
    if (specifier === "./profile") return { Profile: ProfileMarker }
    if (specifier === "./login") return { Login: () => createElement("span", null, "login") }
    if (specifier === "./history") return { History: () => createElement("span", null, "history") }
    if (specifier.endsWith(".css")) return {}
    return nativeRequire(specifier)
  }
  // Transpile the actual TSX source to keep the app alias/JSX config out of node tsc.
  compileFunction(compiled, ["require", "exports"])(localRequire, module)
  const render = () => {
    let tree: Element | null = null
    const Probe = () => {
      tree = module.AccountDialog!()
      return tree
    }
    const html = renderToStaticMarkup(createElement(Probe))
    const nodes = tree ? descendants(tree) : []
    const body = nodes.find(node => node.props.className === "dialog-body")
    const protectedSubtree = nodes.find(node => children(node).some(child => child.type === ProfileMarker))
    return { html, body, protectedSubtree }
  }
  return { controller, render, setOwner: (value: string) => {
    owner = value
  }, close: () => {
    dialog = null
  }, hold: (value?: Promise<void>) => {
    hold = value
  }, fail: () => {
    fail = true
  }, sends: () => sends, verified }
}

describe("b1 actual AccountDialog React render path during real controller reconfirmation", () => {
  it("retains the same owner subtree and hides/disables it while a valid SMS challenge waits through reconfirmation", async () => {
    const h = await harness()
    const challenge = await h.controller.sendOTP({ phone: "+8613900139000", turnstileToken: "test-only", purpose: "bind" })
    const oldGeneration = h.controller.getSnapshot().generation
    const before = h.render()
    const gate = deferred()
    h.hold(gate.promise)
    const refresh = h.controller.reconfirmSession()
    expect(h.controller.getSnapshot().status).toBe("loading")
    const during = h.render()
    gate.resolve()
    await refresh
    const after = h.render()
    expect(during.html).toContain("data-retained-binding-form")
    expect(during.protectedSubtree?.props).toMatchObject({ hidden: true, inert: true })
    expect(before.body?.key).toBe("A")
    expect(during.body?.key).toBe(before.body?.key)
    expect(after.body?.key).toBe(before.body?.key)
    expect(after.protectedSubtree?.props.hidden).toBe(false)
    expect(after.protectedSubtree?.props.inert).toBe(false)
    const verification = { challengeId: challenge.challengeId, code: "123456" }
    await expect(h.controller.bindPhone(verification, oldGeneration)).rejects.toMatchObject({ status: 412 })
    expect(h.verified).toEqual([])
    await h.controller.bindPhone(verification, h.controller.getSnapshot().generation)
    expect(h.verified).toEqual([verification])
    expect(h.sends()).toBe(1)
    h.controller.dispose()
  })
  it("keeps old content mounted but hidden and inert after reconfirmation fails", async () => {
    const h = await harness()
    const before = h.render()
    h.fail()
    await h.controller.reconfirmSession()
    expect(h.controller.getSnapshot().status).toBe("error")
    const failed = h.render()
    expect(failed.html).toContain("data-retained-binding-form")
    expect(failed.protectedSubtree?.props).toMatchObject({ hidden: true, inert: true })
    expect(failed.body?.key).toBe(before.body?.key)
    expect(failed.html).toContain("重试确认")
    h.controller.dispose()
  })
  it("changes the owner key on B and removes the old subtree on logout or explicit close", async () => {
    const h = await harness()
    const before = h.render()
    h.setOwner("B")
    await h.controller.reconfirmSession()
    expect(h.render().body?.key).toBe("B")
    expect(h.render().body?.key).not.toBe(before.body?.key)
    await h.controller.logout()
    expect(h.render().html).toBe("")
    h.controller.dispose()
    const opened = await harness()
    opened.close()
    expect(opened.render().html).toBe("")
    opened.controller.dispose()
  })
})
