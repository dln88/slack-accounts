import { useState, type FormEvent } from 'react'
import type { SendKey, Settings } from '../../../shared/types'
import { Dialog, errorText } from './Dialog'

export function SettingsDialog({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const [sendKey, setSendKey] = useState<SendKey>(settings.sendKey)
  const [minutes, setMinutes] = useState(String(settings.afterSwitchWindowMs / 60000))
  const [hosts, setHosts] = useState(settings.ssoHosts.join('\n'))
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const m = Number(minutes)
    if (!Number.isFinite(m) || m < 0 || m > 60) return setError('Enter between 0 and 60 minutes.')
    try {
      await window.shell.updateSettings({
        sendKey,
        afterSwitchWindowMs: Math.round(m * 60000),
        ssoHosts: hosts
          .split(/[\s,]+/)
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean)
      })
      onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <Dialog title="Settings" onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          In Slack, a message is sent with
          <select value={sendKey} onChange={(e) => setSendKey(e.target.value as SendKey)}>
            <option value="enter">Enter (Slack’s default)</option>
            <option value="modEnter">⌘ Enter</option>
          </select>
          <span className="hint">Match Slack’s Preferences → Advanced → “When writing a message, press Enter to…”.</span>
        </label>
        <label>
          “After switching” guard lasts (minutes)
          <input type="number" min={0} max={60} step={0.5} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label>
          Sign-in providers allowed inside the app
          <textarea rows={5} value={hosts} onChange={(e) => setHosts(e.target.value)} spellCheck={false} />
          <span className="hint">One host per line. Other links open in your default browser.</span>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  )
}
