import { useState, type FormEvent } from 'react'
import { normalizeWorkspaceUrl } from '../../../shared/urls'
import type { Workspace } from '../../../shared/types'
import { Dialog, errorText } from './Dialog'

export function WorkspaceDialog({
  workspace,
  onClose,
  onSaved
}: {
  workspace?: Workspace
  onClose: () => void
  /** Called with the new id after adding (so the next step can add an account), or null after editing. */
  onSaved: (newWorkspaceId: string | null) => void
}) {
  const [name, setName] = useState(workspace?.name ?? '')
  const [url, setUrl] = useState(workspace ? workspace.url.replace(/^https:\/\//, '').replace(/\/$/, '') : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const normalized = normalizeWorkspaceUrl(url)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (workspace) {
        await window.shell.updateWorkspace(workspace.id, { name, url })
        onSaved(null)
      } else {
        onSaved(await window.shell.addWorkspace({ name, url }))
      }
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={workspace ? 'Edit workspace' : 'Add a workspace'} onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme" maxLength={80} />
        </label>
        <label>
          Slack URL
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="acme.slack.com" spellCheck={false} />
          <span className="hint">
            {url && !normalized ? 'Use your workspace address, like acme.slack.com.' : normalized ? `Opens ${normalized}` : 'Find it in Slack under the workspace name menu.'}
          </span>
        </label>
        {workspace && normalized && normalized !== workspace.url && (
          <p className="warn">Changing the URL reloads every account in this workspace.</p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim() || !normalized}>
            {workspace ? 'Save' : 'Add workspace'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
