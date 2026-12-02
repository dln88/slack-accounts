import type { CSSProperties } from 'react'
import { accountsOf } from '../../../shared/configOps'
import type { AccountRuntime, Config, Workspace } from '../../../shared/types'
import { Avatar, Badge, useReorder } from './Rails'

export function AccountRail({
  config,
  runtime,
  workspace,
  onAdd
}: {
  config: Config
  runtime: Record<string, AccountRuntime>
  workspace: Workspace | null
  onAdd: () => void
}) {
  const accounts = workspace ? accountsOf(config, workspace.id) : []
  const reorder = useReorder(
    accounts.map((a) => a.id),
    (ids) => workspace && void window.shell.reorderAccounts(workspace.id, ids)
  )

  return (
    <nav className="acc-rail" aria-label="Accounts">
      <div className="drag-strip" />
      {accounts.map((a, i) => {
        const active = a.id === config.active.accountId
        const rt = runtime[a.id]
        return (
          <button
            key={a.id}
            className={`acc-tile ${active ? 'active' : ''} ${a.suspended ? 'suspended' : ''}`}
            style={{ '--acc-color': a.color } as CSSProperties}
            title={`${a.label}${a.suspended ? ' (suspended)' : ''}${i < 9 ? `  (⌃⌥${i + 1})` : ''}`}
            onClick={() => void window.shell.activateAccount(a.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              void window.shell.showAccountMenu(a.id)
            }}
            {...reorder(a.id)}
          >
            <span className="acc-ring">
              <Avatar name={a.label} color={a.color} image={a.avatar} shape="circle" />
              {!active && rt && <Badge mentions={rt.mentions} unread={rt.unread} />}
            </span>
            <span className="acc-label">{a.label}</span>
          </button>
        )
      })}
      {workspace && (
        <button className="acc-tile add" onClick={onAdd} title={`Add an account to ${workspace.name}`}>
          <span className="acc-ring">
            <span className="avatar circle plus">+</span>
          </span>
          <span className="acc-label">Add</span>
        </button>
      )}
    </nav>
  )
}
