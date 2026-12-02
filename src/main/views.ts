import { BrowserWindow, clipboard, Menu, WebContentsView, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { join } from 'node:path'
import { slackViewBounds } from '../shared/layout'
import { isSlackUrl } from '../shared/urls'
import type { Account, AccountRuntime, Config, GuardStatus, SlackIdentity, UnreadInfo } from '../shared/types'
import { applyNavigationRules, openExternal, setupSession } from './session'

/** Outline Slack's message box in the account color. Harmless if Slack renames these classes. */
const COMPOSER_CSS = `
[data-qa="message_input"], .c-wysiwyg_container {
  box-shadow: 0 0 0 2px var(--sa-color, transparent) !important;
}`

export interface ViewHost {
  window: BrowserWindow
  getConfig(): Config
  /** Runtime state (badges, guard status, loaded) changed. */
  onRuntimeChange(): void
  isDev: boolean
}

const emptyRuntime = (): AccountRuntime => ({ loaded: false, unread: false, mentions: 0, guardStatus: 'unknown' })

/** Owns one WebContentsView per account, each in its own session partition. */
export class AccountViews {
  private views = new Map<string, WebContentsView>()
  private byWebContents = new Map<number, string>()
  private runtime = new Map<string, AccountRuntime>()
  private lastSwitchAt = new Map<string, number>()
  private shownId: string | null = null
  private overlayOpen = false

  constructor(private readonly host: ViewHost) {}

  accountIdFor(wc: WebContents): string | undefined {
    return this.byWebContents.get(wc.id)
  }

  runtimeSnapshot(): Record<string, AccountRuntime> {
    const out: Record<string, AccountRuntime> = {}
    for (const a of this.host.getConfig().accounts) out[a.id] = this.runtime.get(a.id) ?? emptyRuntime()
    return out
  }

  isOverlayOpen(): boolean {
    return this.overlayOpen
  }

  /** Bring views in line with the config: drop removed/suspended ones, show the active account. */
  sync(): void {
    const cfg = this.host.getConfig()
    for (const id of [...this.views.keys()]) {
      const acc = cfg.accounts.find((a) => a.id === id)
      if (!acc || acc.suspended) this.destroy(id)
    }
    for (const id of [...this.runtime.keys()]) if (!cfg.accounts.some((a) => a.id === id)) this.runtime.delete(id)

    const acc = cfg.accounts.find((a) => a.id === cfg.active.accountId) ?? null
    const target = acc && !acc.suspended ? acc : null
    if (target) this.ensure(target, cfg)

    const nextId = target?.id ?? null
    if (nextId !== this.shownId && nextId) this.lastSwitchAt.set(nextId, Date.now())
    this.shownId = nextId

    this.applyVisibility()
    this.layout()
    for (const id of this.views.keys()) this.pushIdentity(id)
    this.updateTitle(cfg)
    if (this.host.window.isFocused()) this.focusActive()
    this.queueBackgroundLoads(cfg)
  }

  // Every account that isn't suspended runs in the background so its notifications and badges
  // work without opening it first. Loaded one at a time so startup stays responsive.
  private backgroundQueue = new Set<string>()
  private backgroundTimer: NodeJS.Timeout | null = null
  private static readonly BACKGROUND_LOAD_GAP_MS = 1500

  private queueBackgroundLoads(cfg: Config): void {
    for (const a of cfg.accounts) if (!a.suspended && !this.views.has(a.id)) this.backgroundQueue.add(a.id)
    this.scheduleBackgroundLoad()
  }

  private scheduleBackgroundLoad(): void {
    if (this.backgroundTimer || this.backgroundQueue.size === 0) return
    this.backgroundTimer = setTimeout(() => {
      this.backgroundTimer = null
      const [id] = this.backgroundQueue
      this.backgroundQueue.delete(id)
      const cfg = this.host.getConfig()
      const acc = cfg.accounts.find((a) => a.id === id)
      if (acc && !acc.suspended && !this.views.has(id) && !this.host.window.isDestroyed()) {
        this.ensure(acc, cfg)
        this.applyVisibility()
        this.layout()
      }
      this.scheduleBackgroundLoad()
    }, AccountViews.BACKGROUND_LOAD_GAP_MS)
  }

  setOverlay(open: boolean): void {
    this.overlayOpen = open
    this.applyVisibility()
    if (!open) this.focusActive()
  }

  layout(): void {
    const [w, h] = this.host.window.getContentSize()
    const bounds = slackViewBounds(w, h)
    for (const v of this.views.values()) v.setBounds(bounds)
  }

  focusActive(): void {
    if (this.overlayOpen || !this.shownId) return
    this.views.get(this.shownId)?.webContents.focus()
  }

  activeWebContents(): WebContents | null {
    return this.shownId ? (this.views.get(this.shownId)?.webContents ?? null) : null
  }

  /** Reload Slack. If the view is stuck on a sign-in provider's page, start over at the workspace URL. */
  reload(accountId: string): void {
    const wc = this.views.get(accountId)?.webContents
    if (!wc) return
    if (isSlackUrl(wc.getURL())) return wc.reload()
    const cfg = this.host.getConfig()
    const acc = cfg.accounts.find((a) => a.id === accountId)
    const ws = acc && cfg.workspaces.find((w) => w.id === acc.workspaceId)
    if (ws) void wc.loadURL(ws.url)
  }

  identityFor(accountId: string): SlackIdentity | null {
    const cfg = this.host.getConfig()
    const acc = cfg.accounts.find((a) => a.id === accountId)
    const ws = acc && cfg.workspaces.find((w) => w.id === acc.workspaceId)
    if (!acc || !ws) return null
    return {
      accountId,
      label: acc.label,
      color: acc.color,
      workspaceName: ws.name,
      guard: acc.guard,
      sendKey: cfg.settings.sendKey,
      afterSwitchWindowMs: cfg.settings.afterSwitchWindowMs,
      lastSwitchAt: this.lastSwitchAt.get(accountId) ?? 0
    }
  }

  setGuardStatus(accountId: string, status: GuardStatus): void {
    this.patchRuntime(accountId, { guardStatus: status })
  }

  setUnread(accountId: string, info: UnreadInfo): void {
    this.patchRuntime(accountId, { unread: info.unread, mentions: info.mentions })
  }

  /** Send a real (trusted) send keystroke after the user confirmed in the guard panel. */
  sendConfirmedKeystroke(accountId: string): void {
    const wc = this.views.get(accountId)?.webContents
    if (!wc) return
    const modifiers: ('meta' | 'shift')[] = this.host.getConfig().settings.sendKey === 'modEnter' ? ['meta'] : []
    wc.focus()
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers })
  }

  destroy(accountId: string): void {
    const view = this.views.get(accountId)
    if (!view) return
    this.views.delete(accountId)
    this.byWebContents.delete(view.webContents.id)
    this.host.window.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
    if (this.shownId === accountId) this.shownId = null
    this.patchRuntime(accountId, emptyRuntime())
  }

  private ensure(acc: Account, cfg: Config): WebContentsView {
    const existing = this.views.get(acc.id)
    if (existing) return existing
    const ws = cfg.workspaces.find((w) => w.id === acc.workspaceId)!

    const view = new WebContentsView({
      webPreferences: {
        session: setupSession(acc.partition),
        preload: join(__dirname, '../preload/slack.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: true
      }
    })
    view.setBackgroundColor('#1a1d21')
    view.setVisible(false)
    this.host.window.contentView.addChildView(view)
    this.views.set(acc.id, view)

    const wc = view.webContents
    this.byWebContents.set(wc.id, acc.id)
    applyNavigationRules(wc, () => this.host.getConfig().settings.ssoHosts)
    wc.on('dom-ready', () => void wc.insertCSS(COMPOSER_CSS))
    wc.on('did-finish-load', () => this.patchRuntime(acc.id, { loaded: true }))
    wc.on('render-process-gone', (_e, details) => {
      this.patchRuntime(acc.id, { loaded: false, guardStatus: 'unknown' })
      if (details.reason !== 'clean-exit') setTimeout(() => !wc.isDestroyed() && wc.reload(), 1000)
    })
    wc.on('context-menu', (_e, params) => this.showContextMenu(wc, params))

    void wc.loadURL(ws.url)
    return view
  }

  private applyVisibility(): void {
    for (const [id, v] of this.views) v.setVisible(id === this.shownId && !this.overlayOpen)
  }

  private pushIdentity(accountId: string): void {
    const identity = this.identityFor(accountId)
    const wc = this.views.get(accountId)?.webContents
    if (identity && wc && !wc.isDestroyed()) wc.send('slack:identity', identity)
  }

  private updateTitle(cfg: Config): void {
    const acc = cfg.accounts.find((a) => a.id === cfg.active.accountId)
    const ws = cfg.workspaces.find((w) => w.id === cfg.active.workspaceId)
    this.host.window.setTitle(acc && ws ? `${acc.label} · ${ws.name}` : 'Slack Accounts')
  }

  private patchRuntime(accountId: string, patch: Partial<AccountRuntime>): void {
    const prev = this.runtime.get(accountId) ?? emptyRuntime()
    const next = { ...prev, ...patch }
    if (JSON.stringify(prev) === JSON.stringify(next)) return
    this.runtime.set(accountId, next)
    this.host.onRuntimeChange()
  }

  private showContextMenu(wc: WebContents, p: Electron.ContextMenuParams): void {
    const items: MenuItemConstructorOptions[] = []
    const sep = () => items.length && items[items.length - 1].type !== 'separator' && items.push({ type: 'separator' })

    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) })
      items.push({ label: 'Add to Dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) })
      sep()
    }
    if (p.linkURL) {
      items.push({ label: 'Open Link in Browser', click: () => openExternal(p.linkURL) })
      items.push({ label: 'Copy Link', click: () => clipboard.writeText(p.linkURL) })
      sep()
    }
    if (p.mediaType === 'image' && p.srcURL) {
      items.push({ label: 'Copy Image', click: () => wc.copyImageAt(p.x, p.y) })
      items.push({ label: 'Save Image', click: () => wc.downloadURL(p.srcURL) })
      sep()
    }
    if (p.isEditable) {
      items.push(
        { role: 'cut', enabled: p.editFlags.canCut },
        { role: 'copy', enabled: p.editFlags.canCopy },
        { role: 'paste', enabled: p.editFlags.canPaste },
        { role: 'pasteAndMatchStyle', enabled: p.editFlags.canPaste },
        { role: 'selectAll' }
      )
    } else if (p.selectionText.trim()) {
      items.push({ role: 'copy' })
    }
    if (this.host.isDev) {
      sep()
      items.push({ label: 'Inspect Element', click: () => wc.inspectElement(p.x, p.y) })
    }
    while (items.length && items[items.length - 1].type === 'separator') items.pop()
    if (items.length) Menu.buildFromTemplate(items).popup({ window: this.host.window })
  }
}
