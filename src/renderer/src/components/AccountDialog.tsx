import { useState, type FormEvent } from 'react'
import { ACCOUNT_COLORS, nextColor, readableTextColor } from '../../../shared/colors'
import { accountsOf } from '../../../shared/configOps'
import type { Account, Config, GuardMode } from '../../../shared/types'
import { Dialog, errorText } from './Dialog'

const GUARD_OPTIONS: { value: GuardMode; title: string; detail: string }[] = [
  { value: 'afterSwitch', title: 'After switching', detail: 'Confirm the first message sent shortly after you switch to this account.' },
  { value: 'always', title: 'Always', detail: 'Confirm every message. Good for accounts you use rarely.' },
  { value: 'off', title: 'Off', detail: 'Never ask.' }
]

export function AccountDialog({
  config,
  workspaceId,
  account,
  onClose
}: {
  config: Config
  workspaceId: string
  account?: Account
  onClose: () => void
}) {
  const ws = config.workspaces.find((w) => w.id === workspaceId)
  const siblings = accountsOf(config, workspaceId).filter((a) => a.id !== account?.id)
  const [label, setLabel] = useState(account?.label ?? '')
  const [color, setColor] = useState(account?.color ?? nextColor(siblings.map((a) => a.color)))
  const [guard, setGuard] = useState<GuardMode>(account?.guard ?? 'afterSwitch')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const clash = siblings.find((a) => a.color.toLowerCase() === color.toLowerCase())

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (account) await window.shell.updateAccount(account.id, { label, color, guard })
      else await window.shell.addAccount(workspaceId, { label, color, guard })
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={account ? `Edit ${account.label}` : `Add an account to ${ws?.name ?? 'workspace'}`} onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Label
          <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Sam (Main)" maxLength={80} />
          <span className="hint">Shown on the rail, the banner and notifications.</span>
        </label>

        <fieldset>
          <legend>Color</legend>
          <div className="swatches">
            {ACCOUNT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch ${c.toLowerCase() === color.toLowerCase() ? 'selected' : ''}`}
                style={{ background: c, color: readableTextColor(c) }}
                aria-label={`Color ${c}`}
                onClick={() => setColor(c)}
              >
                {c.toLowerCase() === color.toLowerCase() ? '✓' : ''}
              </button>
            ))}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Custom color" />
          </div>
          {clash && <span className="warn">{clash.label} already uses this color. Distinct colors make mix-ups less likely.</span>}
        </fieldset>

        <fieldset>
          <legend>Confirm before sending</legend>
          {GUARD_OPTIONS.map((o) => (
            <label key={o.value} className="radio">
              <input type="radio" name="guard" checked={guard === o.value} onChange={() => setGuard(o.value)} />
              <span>
                <strong>{o.title}</strong>
                <span className="hint">{o.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {!account && (
          <p className="hint">
            After adding, sign in to Slack in the page that opens. If Google sign-in is blocked, choose “sign in with email” and use the code Slack sends.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !label.trim()}>
            {account ? 'Save' : 'Add account'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
