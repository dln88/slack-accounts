import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { accountsOf } from '../../shared/configOps'
import { ACCOUNT_RAIL_W, BANNER_H, FRAME_W, WORKSPACE_RAIL_W } from '../../shared/layout'
import type { ShellState, UiCommand } from '../../shared/types'
import { AccountBanner } from './components/AccountBanner'
import { AccountDialog } from './components/AccountDialog'
import { AccountRail } from './components/AccountRail'
import { SettingsDialog } from './components/SettingsDialog'
import { WorkspaceDialog } from './components/WorkspaceDialog'
import { WorkspaceRail } from './components/WorkspaceRail'

type Dialog =
  | { kind: 'workspace'; id?: string }
  | { kind: 'account'; workspaceId: string; id?: string }
  | { kind: 'settings' }
  | null

export function App() {
  const [state, setState] = useState<ShellState | null>(null)
  const [dialog, setDialogState] = useState<Dialog>(null)

  useEffect(() => {
    void window.shell.getState().then(setState)
    return window.shell.onState(setState)
  }, [])

  const setDialog = useCallback((d: Dialog) => {
    setDialogState(d)
    // Slack views sit above this UI, so hide the active one while a dialog is open.
    void window.shell.setOverlay(d !== null)
  }, [])

  useEffect(
    () =>
      window.shell.onUiCommand((cmd: UiCommand) => {
        if (!state) return
        switch (cmd.type) {
          case 'addWorkspace':
            return setDialog({ kind: 'workspace' })
          case 'editWorkspace':
            return setDialog({ kind: 'workspace', id: cmd.id })
          case 'addAccount':
            return setDialog({ kind: 'account', workspaceId: cmd.workspaceId })
          case 'editAccount': {
            const acc = state.config.accounts.find((a) => a.id === cmd.id)
            return acc && setDialog({ kind: 'account', workspaceId: acc.workspaceId, id: acc.id })
          }
          case 'settings':
            return setDialog({ kind: 'settings' })
        }
      }),
    [state, setDialog]
  )

  if (!state) return null
  const { config, runtime } = state
  const ws = config.workspaces.find((w) => w.id === config.active.workspaceId) ?? null
  const acc = config.accounts.find((a) => a.id === config.active.accountId) ?? null
  const frameColor = acc && !acc.suspended && !dialog ? acc.color : 'var(--surface)'

  return (
    <div
      className="shell"
      style={
        {
          '--ws-rail-w': `${WORKSPACE_RAIL_W}px`,
          '--acc-rail-w': `${ACCOUNT_RAIL_W}px`,
          '--banner-h': `${BANNER_H}px`,
          '--frame-w': `${FRAME_W}px`
        } as CSSProperties
      }
    >
      <WorkspaceRail
        config={config}
        runtime={runtime}
        onAdd={() => setDialog({ kind: 'workspace' })}
      />
      <AccountRail
        config={config}
        runtime={runtime}
        workspace={ws}
        onAdd={() => ws && setDialog({ kind: 'account', workspaceId: ws.id })}
      />
      <main className="main">
        <AccountBanner
          workspace={ws}
          account={acc}
          runtime={acc ? runtime[acc.id] : undefined}
          onSettings={() => setDialog({ kind: 'settings' })}
          onEditAccount={() => acc && setDialog({ kind: 'account', workspaceId: acc.workspaceId, id: acc.id })}
        />
        <div className="frame" style={{ background: frameColor }}>
          <div className="stage">
            {!dialog && <EmptyState state={state} onAddWorkspace={() => setDialog({ kind: 'workspace' })} onAddAccount={(wsId) => setDialog({ kind: 'account', workspaceId: wsId })} />}
          </div>
        </div>
      </main>

      {dialog?.kind === 'workspace' && (
        <WorkspaceDialog
          workspace={dialog.id ? config.workspaces.find((w) => w.id === dialog.id) : undefined}
          onClose={() => setDialog(null)}
          onSaved={(newWorkspaceId) =>
            newWorkspaceId ? setDialog({ kind: 'account', workspaceId: newWorkspaceId }) : setDialog(null)
          }
        />
      )}
      {dialog?.kind === 'account' && (
        <AccountDialog
          config={config}
          workspaceId={dialog.workspaceId}
          account={dialog.id ? config.accounts.find((a) => a.id === dialog.id) : undefined}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'settings' && <SettingsDialog settings={config.settings} onClose={() => setDialog(null)} />}
    </div>
  )
}

function EmptyState({
  state,
  onAddWorkspace,
  onAddAccount
}: {
  state: ShellState
  onAddWorkspace: () => void
  onAddAccount: (workspaceId: string) => void
}) {
  const { config } = state
  const ws = config.workspaces.find((w) => w.id === config.active.workspaceId)
  const acc = config.accounts.find((a) => a.id === config.active.accountId)

  if (!ws) {
    return (
      <div className="empty">
        <h1>Add your first workspace</h1>
        <p>Add a workspace, then add each account you use in it. Every account gets its own sign-in and its own color.</p>
        <button className="primary" onClick={onAddWorkspace}>
          Add a workspace
        </button>
      </div>
    )
  }
  if (accountsOf(config, ws.id).length === 0) {
    return (
      <div className="empty">
        <h1>No accounts in {ws.name} yet</h1>
        <p>Add an account, then sign in to Slack in the page that opens.</p>
        <button className="primary" onClick={() => onAddAccount(ws.id)}>
          Add an account
        </button>
      </div>
    )
  }
  if (acc?.suspended) {
    return (
      <div className="empty">
        <h1>{acc.label} is suspended</h1>
        <p>Suspended accounts use no memory and get no notifications.</p>
        <button className="primary" onClick={() => void window.shell.activateAccount(acc.id)}>
          Resume
        </button>
      </div>
    )
  }
  return <div className="empty muted">Loading Slack…</div>
}
