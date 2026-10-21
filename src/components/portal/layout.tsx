import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import type { ColumnID, SourceID } from "@shared/types"
import type { PortalLayout } from "@shared/portal-layout"
import { layoutSources, modulePresets, moveItem, validateLayout } from "@shared/portal-layout"
import { sources } from "@shared/sources"
import { SourceIcon } from "./feed"

const dragType = "application/x-jingman-sort"
export function SortableButton({ id, group, items, children, className = "", active, enabled = true, vertical = false, onMove, onClick }: {
  id: string
  group: string
  items: readonly string[]
  children: ReactNode
  className?: string
  active?: boolean
  enabled?: boolean
  vertical?: boolean
  onMove: (id: string, target: string, edge: "before" | "after") => void
  onClick?: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const [edge, setEdge] = useState<"before" | "after" | null>(null)
  return (
    <button
      type="button"
      className={`${className} sortable-button${active ? " active" : ""}${dragging ? " is-dragging" : ""}${edge ? ` drop-${edge}` : ""}`}
      aria-pressed={active}
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
      title={enabled ? "拖动调整顺序，也可按 Alt + 方向键" : undefined}
      data-sort-id={id}
      data-sort-group={group}
      data-orientation={vertical ? "vertical" : "horizontal"}
      draggable={enabled}
      onClick={onClick}
      onKeyDown={(event) => {
        if (!enabled || !event.altKey || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return
        event.preventDefault()
        const backward = event.key === "ArrowLeft" || event.key === "ArrowUp"
        const target = items[items.indexOf(id) + (backward ? -1 : 1)]
        if (target) onMove(id, target, backward ? "before" : "after")
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move"
        event.dataTransfer.setData(dragType, JSON.stringify({ group, id }))
        setDragging(true)
      }}
      onDragEnd={() => {
        setDragging(false)
        setEdge(null)
      }}
      onDragOver={(event) => {
        if (!enabled || !event.dataTransfer.types.includes(dragType)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        const rect = event.currentTarget.getBoundingClientRect()
        setEdge((vertical ? event.clientY - rect.top < rect.height / 2 : event.clientX - rect.left < rect.width / 2) ? "before" : "after")
      }}
      onDragLeave={() => setEdge(null)}
      onDrop={(event) => {
        event.preventDefault()
        if (!enabled) return
        try {
          const data = JSON.parse(event.dataTransfer.getData(dragType))
          if (data.group === group && typeof data.id === "string" && items.includes(data.id))
            onMove(data.id, id, edge ?? "before")
        } catch {}
        setEdge(null)
      }}
    >
      {children}
    </button>
  )
}
export type LayoutEditor = { kind: "platforms" } | { kind: "module", id?: string }
export function sourceTitle(id: SourceID) {
  return sources[id].name + (sources[id].title ? ` · ${sources[id].title}` : "")
}

export function LayoutDialog({ editor, layout, column, defaults, close, save }: {
  editor: LayoutEditor
  layout: PortalLayout
  column: ColumnID
  defaults: SourceID[]
  close: () => void
  save: (layout: PortalLayout) => void
}) {
  const existing = editor.kind === "module" ? layout.modules.find(m => m.id === editor.id) : undefined
  const [name, setName] = useState(existing?.name ?? "")
  const [selected, setSelected] = useState<SourceID[]>(existing ? [...existing.sources] : editor.kind === "platforms" ? layoutSources(column, defaults, layout) : [])
  const [query, setQuery] = useState("")
  const [error, setError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const all = Object.entries(sources).filter(([id, s]) => !s.redirect && (`${id} ${s.name} ${s.title ?? ""}`).toLowerCase().includes(query.toLowerCase()))
  const commit = (next: PortalLayout) => {
    try {
      save(validateLayout(next))
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，请重试")
    }
  }
  const apply = () => {
    if (editor.kind === "platforms") {
      commit({ ...layout, views: { ...layout.views, [column]: selected } })
    } else {
      const module = { id: existing?.id ?? `module-${crypto.randomUUID()}`, name, sources: selected }
      commit({ ...layout, modules: existing ? layout.modules.map(m => m.id === existing.id ? module : m) : [...layout.modules, module] })
    }
  }
  return (
    <dialog
      ref={dialog}
      className="portal-dialog layout-dialog"
      aria-labelledby="layout-title"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault()
          apply()
        }}
      >
        <div className="panel-heading">
          <h2 id="layout-title">{editor.kind === "platforms" ? "管理平台" : existing ? "编辑栏目" : "添加栏目"}</h2>
          <button type="button" className="icon-button" aria-label="关闭自定义设置" onClick={close}><span className="i-ph:x" /></button>
        </div>
        <p className="dialog-description">勾选想看的平台；拖动已选平台调整顺序，也可用上移、下移按钮。最多24个平台。</p>
        {editor.kind === "module" && (
          <>
            {!existing && (
              <div className="module-presets">
                {modulePresets.map(preset => (
                  <button key={preset.id} type="button" disabled={layout.modules.some(m => m.id === preset.id || m.name.toLowerCase() === preset.name.toLowerCase())} onClick={() => commit({ ...layout, modules: [...layout.modules, structuredClone(preset)] })}>
                    <span className="i-ph:plus" />
                    添加
                    {preset.name}
                  </button>
                ))}
              </div>
            )}
            <label className="module-name-label">
              栏目名称
              <input autoFocus required maxLength={24} className="dialog-search" value={name} placeholder="例如：我的AI资讯" onChange={event => setName(event.target.value)} />
            </label>
          </>
        )}
        <div className="layout-picker">
          <section aria-label="可选平台">
            <input autoFocus={editor.kind === "platforms"} type="search" className="dialog-search" value={query} onChange={event => setQuery(event.target.value)} aria-label="搜索可选平台" placeholder="搜索平台，如 AIhot、AMZ123" />
            <div className="platform-choices">
              {all.map(([key]) => {
                const id = key as SourceID
                return (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(id)}
                      onChange={(event) => {
                        if (event.target.checked && selected.length >= 24) {
                          setError("每个栏目最多24个平台")
                          return
                        }
                        setError("")
                        setSelected(ids => event.target.checked ? [...ids, id] : ids.filter(x => x !== id))
                      }}
                    />
                    <SourceIcon id={id} />
                    <span>{sourceTitle(id)}</span>
                  </label>
                )
              })}
              {!all.length && <p className="widget-empty">没有匹配的平台</p>}
            </div>
          </section>
          <section className="selected-platforms" aria-label="已选平台及顺序">
            <h3>
              已选平台
              <small>
                {selected.length}
                {" "}
                / 24
              </small>
            </h3>
            <div className="selected-platform-list">
              {selected.map((id, index) => (
                <div className="selected-platform-row" key={id}>
                  <SortableButton id={id} group="layout-editor" items={selected} vertical onMove={(from, to, edge) => setSelected(ids => moveItem(ids, from as SourceID, to as SourceID, edge))}>
                    <span className="i-ph:dots-six-vertical" />
                    <SourceIcon id={id} />
                    <span>{sourceTitle(id)}</span>
                  </SortableButton>
                  <button type="button" className="icon-button" aria-label={`上移${sourceTitle(id)}`} disabled={index === 0} onClick={() => setSelected(ids => moveItem(ids, id, ids[index - 1]))}><span className="i-ph:arrow-up" /></button>
                  <button type="button" className="icon-button" aria-label={`下移${sourceTitle(id)}`} disabled={index === selected.length - 1} onClick={() => setSelected(ids => moveItem(ids, id, ids[index + 1], "after"))}><span className="i-ph:arrow-down" /></button>
                  <button type="button" className="icon-button" aria-label={`移除${sourceTitle(id)}`} onClick={() => setSelected(ids => ids.filter(x => x !== id))}><span className="i-ph:x" /></button>
                </div>
              ))}
              {!selected.length && <p className="widget-empty">从左侧勾选想看的平台</p>}
            </div>
          </section>
        </div>
        {error && <p className="layout-error" role="alert">{error}</p>}
        <div className="layout-actions">
          {existing
            ? (
                <button
                  type="button"
                  className="layout-delete"
                  onClick={() => {
                    const next = { ...layout, modules: layout.modules.filter(m => m.id !== existing.id) }
                    if (next.activeModule === existing.id) delete next.activeModule
                    commit(next)
                  }}
                >
                  删除栏目
                </button>
              )
            : editor.kind === "platforms" && (
              <button
                type="button"
                onClick={() => {
                  const next = { ...layout, views: { ...layout.views } }
                  delete next.views[column]
                  commit(next)
                }}
              >
                恢复默认
              </button>
            )}
          <span />
          <button type="button" onClick={close}>取消</button>
          <button type="submit" className="primary-button">保存设置</button>
        </div>
      </form>
    </dialog>
  )
}
