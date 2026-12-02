import { readableTextColor } from '../../../shared/colors'
import type { Account, AccountRuntime, Workspace } from '../../../shared/types'

const GUARD_LABEL = { afterSwitch: 'Confirm after switch', always: 'Confirm every send', off: 'No send confirmation' } as const

export function AccountBanner({
  workspace,
  account,
  runtime,
  onSettings,
  onEditAccount
}: {
  workspace: Workspace | null
  account: Account | null
  runtime?: AccountRuntime
  onSettings: () => void
  onEditAccount: () => void
}) {
  const bg = account && !account.suspended ? account.color : 'var(--surface)'
  const fg = account && !account.suspended ? readableTextColor(account.color) : 'var(--text)'
  const missing = account && account.guard !== 'off' && runtime?.guardStatus === 'missing'

  return (
    <header className="banner" style={{ background: bg, color: fg }}>
      {account && workspace ? (
        <div className="who">
          <span className="who-label">{account.label}</span>
          <span className="who-ws">· {workspace.name}</span>
        </div>
      ) : (
        <div className="who">
          <span className="who-ws">{workspace?.name ?? 'Slack Accounts'}</span>
        </div>
      )}
      <div className="banner-actions">
        {account && !account.suspended && (
          <button
            className={`pill ${missing ? 'pill-warn' : ''}`}
            onClick={onEditAccount}
            title={
              missing
                ? 'The message box was not found on this page, so sends cannot be confirmed. Slack may have changed its layout.'
                : 'Change in account settings'
            }
          >
            {missing ? '⚠ Guard: message box not found' : GUARD_LABEL[account.guard]}
          </button>
        )}
        <button className="icon-btn" onClick={onSettings} title="Settings (⌘,)" aria-label="Settings">
          ⚙
        </button>
      </div>
    </header>
  )
}
