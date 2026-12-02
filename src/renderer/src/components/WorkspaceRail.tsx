import { accountsOf } from '../../../shared/configOps'
import type { AccountRuntime, Config } from '../../../shared/types'
import { Avatar, Badge, useReorder } from './Rails'

export function WorkspaceRail({
  config,
  runtime,
  onAdd
}: {
  config: Config
  runtime: Record<string, AccountRuntime>
  onAdd: () => void
}) {
  const reorder = useReorder(
    config.workspaces.map((w) => w.id),
    (ids) => void window.shell.reorderWorkspaces(ids)
  )

  return (
    <nav className="ws-rail" aria-label="Workspaces">
      <div className="drag-strip" />
      {config.workspaces.map((w, i) => {
        const accs = accountsOf(config, w.id)
        const mentions = accs.reduce((n, a) => n + (runtime[a.id]?.mentions ?? 0), 0)
        const unread = accs.some((a) => runtime[a.id]?.unread)
        const active = w.id === config.active.workspaceId
        return (
          <button
            key={w.id}
            className={`ws-tile ${active ? 'active' : ''}`}
            title={`${w.name}${i < 9 ? `  (⌃⌘${i + 1})` : ''}`}
            onClick={() => void window.shell.activateWorkspace(w.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              void window.shell.showWorkspaceMenu(w.id)
            }}
            {...reorder(w.id)}
          >
            <Avatar name={w.name} image={w.icon} shape="square" />
            {!active && <Badge mentions={mentions} unread={unread} />}
          </button>
        )
      })}
      <button className="ws-tile add" title="Add workspace" onClick={onAdd} aria-label="Add workspace">
        +
      </button>
    </nav>
  )
}
