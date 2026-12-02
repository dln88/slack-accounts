/**
 * Runs in every Slack account view (sandboxed, isolated world). Responsibilities:
 *  - send guard: hold Enter / Send-button sends for confirmation when armed
 *  - label web notifications with the account name and switch accounts on click
 *  - report unread/mention counts and whether the message box was found
 * Slack's DOM is not a stable API: every selector here is best effort and fails visibly
 * (guard status "missing") rather than silently.
 */
import { contextBridge, ipcRenderer } from 'electron'
import {
  BYPASS_TTL_MS,
  CONFIRM_ARM_DELAY_MS,
  confirmKeyLabel,
  isConfirmKeystroke,
  isGuardArmed,
  shouldIntercept,
  type ComposerSnapshot,
  type GuardState
} from '../shared/guard'
import { readableTextColor } from '../shared/colors'
import { IPC, type GuardStatus, type SlackIdentity, type SlackPageInfo, type UnreadInfo } from '../shared/types'

let identity: SlackIdentity | null = null
let confirmedForSwitchAt: number | null = null
let bypassUntil = 0

// ---------------------------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------------------------

function applyIdentity(next: SlackIdentity) {
  if (identity && identity.lastSwitchAt !== next.lastSwitchAt) confirmedForSwitchAt = null
  identity = next
  const root = document.documentElement
  if (!root) return
  root.style.setProperty('--sa-color', next.color)
  root.dataset.saLabel = next.label
  reportGuardStatus()
}

// ---------------------------------------------------------------------------------------------
// Slack's "Launching <workspace>… / use Slack in your browser" page after sign-in. The app blocks
// slack:// hand-offs to the desktop app, so take the "use Slack in your browser" path instead.
// ---------------------------------------------------------------------------------------------

function skipDesktopAppRedirect(attempt = 0) {
  if (!location.pathname.startsWith('/ssb/redirect')) return
  const link =
    document.querySelector<HTMLAnchorElement>('a[data-qa="ssb_redirect_open_in_browser"]') ??
    [...document.querySelectorAll('a')].find((a) => /in your browser/i.test(a.textContent ?? ''))
  // Clicking runs Slack's own handler, which remembers the "use in browser" choice.
  if (link) return link.click()
  if (attempt < 20) setTimeout(() => skipDesktopAppRedirect(attempt + 1), 250)
  else location.replace('https://app.slack.com/client')
}
document.addEventListener('DOMContentLoaded', () => skipDesktopAppRedirect())

ipcRenderer.on(IPC.slackIdentity, (_e, next: SlackIdentity) => applyIdentity(next))
void ipcRenderer.invoke(IPC.slackHello).then((id: SlackIdentity | null) => id && applyIdentity(id))
document.addEventListener('DOMContentLoaded', () => identity && applyIdentity(identity))

function guardState(): GuardState | null {
  if (!identity) return null
  return {
    mode: identity.guard,
    lastSwitchAt: identity.lastSwitchAt,
    confirmedForSwitchAt,
    afterSwitchWindowMs: identity.afterSwitchWindowMs
  }
}

// ---------------------------------------------------------------------------------------------
// Finding Slack's message box
// ---------------------------------------------------------------------------------------------

const COMPOSER_CONTAINER = '[data-qa="message_input"], [data-qa="message-input"], .c-wysiwyg_container, .p-message_input'
const NOT_A_COMPOSER = '[role="search"], [data-qa*="search"], [data-qa*="jumper"], [data-qa*="quick_switcher"]'
const SEND_BUTTON = 'button[data-qa="texty_send_button"], button[aria-label="Send now"], button[aria-label="Send message"]'
const ANY_COMPOSER = `${COMPOSER_CONTAINER.split(', ')
  .map((s) => `${s} [contenteditable="true"]`)
  .join(', ')}, .ql-editor[contenteditable="true"]`

function composerEditable(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target : null
  const editable = el?.closest<HTMLElement>('[contenteditable="true"]')
  if (!editable || editable.closest(NOT_A_COMPOSER)) return null
  if (editable.closest(COMPOSER_CONTAINER) || editable.classList.contains('ql-editor')) return editable
  if (editable.getAttribute('role') === 'textbox' && /message/i.test(editable.getAttribute('aria-label') ?? '')) return editable
  return null
}

function composerContainer(editable: HTMLElement): Element {
  return editable.closest(COMPOSER_CONTAINER) ?? editable.parentElement?.parentElement?.parentElement ?? editable
}

function isVisible(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** Slack's own autocomplete menu (@mention, #channel, :emoji:). */
const AUTOCOMPLETE_MENU = '[data-qa="texty_autocomplete_menu"], .c-texty_autocomplete'

/**
 * The part of an element that is actually on screen, after clipping by scrolling ancestors.
 * A long mention list is a tall <ul> scrolled inside a short box; its own rectangle reaches far
 * below what the user sees.
 */
function visibleRect(el: Element): { top: number; bottom: number; left: number; right: number } | null {
  let { top, bottom, left, right } = el.getBoundingClientRect()
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
    const r = p.getBoundingClientRect()
    top = Math.max(top, r.top)
    bottom = Math.min(bottom, r.bottom)
    left = Math.max(left, r.left)
    right = Math.min(right, r.right)
  }
  return bottom > top && right > left ? { top, bottom, left, right } : null
}

/**
 * An autocomplete list (@mention, #channel, :emoji:) is open next to the message box, so Enter
 * picks an item instead of sending. Errs towards "not open": a wrong "open" would let a send
 * through unguarded, while a wrong "not open" only shows the panel once too often.
 */
function popupOpen(editable: HTMLElement): boolean {
  if (editable.getAttribute('aria-expanded') === 'true') return true
  if (editable.getAttribute('aria-activedescendant')) return true
  const box = composerContainer(editable).getBoundingClientRect()
  const overlaps = (r: { left: number; right: number }) => r.left < box.right && r.right > box.left
  const endsAbove = (r: { bottom: number }) => r.bottom <= box.top + 12 && r.bottom >= box.top - 700
  const startsBelow = (r: { top: number }) => r.top >= box.bottom - 12 && r.top <= box.bottom + 700
  for (const menu of document.querySelectorAll(AUTOCOMPLETE_MENU)) {
    const r = visibleRect(menu)
    if (r && overlaps(r) && (endsAbove(r) || startsBelow(r))) return true
  }
  for (const lb of document.querySelectorAll('[role="listbox"]')) {
    const r = visibleRect(lb)
    if (r && overlaps(r) && endsAbove(r)) return true
  }
  return false
}

function composerIsEmpty(editable: HTMLElement): boolean {
  if ((editable.innerText ?? '').trim().length > 0) return false
  // Files attached with no text still get sent.
  const container = composerContainer(editable)
  return !container.querySelector('[data-qa*="upload"], [data-qa*="attachment"], [data-qa*="file"], img[src^="blob:"]')
}

function snapshot(editable: HTMLElement | null): ComposerSnapshot {
  if (!editable) return { isComposer: false, isEmpty: true, popupOpen: false }
  return { isComposer: true, isEmpty: composerIsEmpty(editable), popupOpen: popupOpen(editable) }
}

function channelName(): string {
  // Slack client titles look like "general (Channel) - Acme - Slack"; take the first part.
  // Only trust it on a channel/DM page, otherwise it is some other page's title.
  if (!/^\/client\/[^/]+\/[CDG][A-Z0-9]+/.test(location.pathname)) return ''
  const first = document.title
    .split(/ [-|·] /)[0]
    ?.replace(/^[*!]\s*/, '')
    .replace(/\s*\((Channel|DM|Private channel)\)\s*$/i, '')
    .trim()
  return first && !/^slack$/i.test(first) ? first : ''
}

// ---------------------------------------------------------------------------------------------
// Confirmation panel (shadow DOM so Slack's CSS can't touch it)
// ---------------------------------------------------------------------------------------------

interface Pending {
  editable: HTMLElement | null
  openedAt: number
  host: HTMLElement
}
let pending: Pending | null = null

function openPanel(editable: HTMLElement | null) {
  if (!identity || pending) return
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;'
  const root = host.attachShadow({ mode: 'closed' })
  const color = identity.color
  const fg = readableTextColor(color)
  const where = channelName()
  const preview = (editable?.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 160)

  root.innerHTML = `
    <style>
      .backdrop { position:fixed; inset:0; background:rgba(0,0,0,.45); display:flex; align-items:center; justify-content:center;
        font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      .card { width:min(440px, calc(100vw - 32px)); background:#fff; color:#1d1c1d; border-radius:12px; overflow:hidden;
        box-shadow:0 18px 50px rgba(0,0,0,.35); border:3px solid ${color}; }
      .head { background:${color}; color:${fg}; padding:12px 16px; font-weight:700; font-size:16px; }
      .body { padding:14px 16px 4px; }
      .where { color:#616061; margin-bottom:8px; }
      .preview { background:#f4f4f4; border-radius:8px; padding:8px 10px; color:#1d1c1d; max-height:90px; overflow:hidden;
        white-space:pre-wrap; word-break:break-word; }
      .actions { display:flex; gap:8px; justify-content:flex-end; padding:14px 16px 16px; }
      button { font:inherit; border-radius:8px; padding:8px 14px; cursor:pointer; border:1px solid #ccc; background:#fff; color:#1d1c1d; }
      button.send { background:${color}; color:${fg}; border-color:${color}; font-weight:700; }
      kbd { font:inherit; opacity:.75; margin-left:6px; }
      @media (prefers-color-scheme: dark) {
        .card { background:#1a1d21; color:#d1d2d3; } .where { color:#ababad; }
        .preview { background:#222529; color:#d1d2d3; } button { background:#222529; color:#d1d2d3; border-color:#555; }
      }
    </style>
    <div class="backdrop" part="backdrop">
      <div class="card" role="dialog" aria-modal="true">
        <div class="head"></div>
        <div class="body"><div class="where"></div><div class="preview"></div></div>
        <div class="actions">
          <button class="cancel">Cancel<kbd>Esc</kbd></button>
          <button class="send"></button>
        </div>
      </div>
    </div>`
  // Text goes in via textContent so message content can never inject markup.
  root.querySelector('.head')!.textContent = `Send as ${identity.label}?`
  root.querySelector('.where')!.textContent = `${identity.workspaceName}${where ? ` · ${where}` : ''}`
  const prev = root.querySelector<HTMLElement>('.preview')!
  if (preview) prev.textContent = preview
  else prev.remove()
  const sendBtn = root.querySelector<HTMLButtonElement>('.send')!
  sendBtn.textContent = `Send as ${identity.label}`
  const kbd = document.createElement('kbd')
  kbd.textContent = confirmKeyLabel(identity.sendKey)
  sendBtn.append(kbd)

  // Keep focus in Slack's message box: clicking the panel must not blur it.
  root.addEventListener('mousedown', (e) => e.preventDefault())
  root.querySelector('.backdrop')!.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closePanel(false)
  })
  root.querySelector('.cancel')!.addEventListener('click', () => closePanel(false))
  sendBtn.addEventListener('click', () => closePanel(true))

  document.documentElement.append(host)
  pending = { editable, openedAt: Date.now(), host }
}

function closePanel(send: boolean) {
  if (!pending) return
  const { editable, host } = pending
  pending = null
  host.remove()
  editable?.focus()
  if (!send || !identity) return
  confirmedForSwitchAt = identity.lastSwitchAt
  bypassUntil = Date.now() + BYPASS_TTL_MS
  // Slack ignores synthetic in-page key events, so main sends a real keystroke.
  ipcRenderer.send(IPC.slackSendConfirmed)
}

// ---------------------------------------------------------------------------------------------
// Event interception. Registered before any Slack script, in the capture phase of window,
// so these handlers run first.
// ---------------------------------------------------------------------------------------------

function block(e: Event) {
  e.preventDefault()
  e.stopImmediatePropagation()
}

window.addEventListener(
  'keydown',
  (e) => {
    if (pending) {
      if (e.isComposing) return
      if (e.key === 'Escape') return block(e), closePanel(false)
      if (identity && isConfirmKeystroke(e, identity.sendKey)) {
        block(e)
        if (Date.now() - pending.openedAt >= CONFIRM_ARM_DELAY_MS) closePanel(true)
        return
      }
      // Modal: nothing reaches Slack while the panel is open.
      return block(e)
    }

    const g = guardState()
    if (!g || !identity) return
    const bypass = e.isTrusted && Date.now() < bypassUntil
    const editable = composerEditable(e.target)
    if (bypass && e.key === 'Enter') bypassUntil = 0
    if (
      shouldIntercept({
        key: e,
        composer: snapshot(editable),
        guard: g,
        sendKey: identity.sendKey,
        now: Date.now(),
        bypass
      })
    ) {
      block(e)
      openPanel(editable)
    }
  },
  true
)

window.addEventListener(
  'click',
  (e) => {
    if (pending) return
    const btn = e.target instanceof Element ? e.target.closest(SEND_BUTTON) : null
    if (!btn) return
    const g = guardState()
    if (!g || !isGuardArmed(g, Date.now())) return
    const container = btn.closest(COMPOSER_CONTAINER) ?? btn.parentElement?.parentElement?.parentElement
    const editable = container?.querySelector<HTMLElement>('[contenteditable="true"]') ?? null
    if (editable && composerIsEmpty(editable)) return
    block(e)
    openPanel(editable)
  },
  true
)

// Clicks on the send button fire mousedown/pointerdown first; Slack may act on those too.
for (const type of ['mousedown', 'pointerdown', 'mouseup', 'pointerup'] as const) {
  window.addEventListener(
    type,
    (e) => {
      if (pending) return
      const btn = e.target instanceof Element ? e.target.closest(SEND_BUTTON) : null
      const g = guardState()
      if (btn && g && isGuardArmed(g, Date.now())) e.stopImmediatePropagation()
    },
    true
  )
}

// ---------------------------------------------------------------------------------------------
// Guard status: did we find a message box where one should be?
// ---------------------------------------------------------------------------------------------

let lastStatus: GuardStatus | null = null
let missingSince = 0

function reportGuardStatus() {
  let status: GuardStatus
  if (!identity) status = 'unknown'
  else if (identity.guard === 'off') status = 'off'
  else if (document.querySelector(ANY_COMPOSER)) {
    status = 'active'
    missingSince = 0
  } else if (/^\/client\/[^/]+\/[CDG][A-Z0-9]+/.test(location.pathname)) {
    // On a channel/DM page with no message box for 8s: Slack probably changed its markup.
    missingSince ||= Date.now()
    status = Date.now() - missingSince > 8000 ? 'missing' : (lastStatus ?? 'unknown')
  } else {
    status = lastStatus === 'active' ? 'active' : 'unknown'
  }
  if (status !== lastStatus) {
    lastStatus = status
    ipcRenderer.send(IPC.slackGuardStatus, status)
  }
}

// ---------------------------------------------------------------------------------------------
// Unread / mention counts (best effort: Slack has no public signal for this)
// ---------------------------------------------------------------------------------------------

let lastUnread = ''

function readUnread(): UnreadInfo {
  let mentions = 0
  // Per-channel/DM mention counts in the sidebar. The "section header update" dot isn't a mention.
  const badges = document.querySelectorAll(
    '.p-channel_sidebar__badge:not(.p-channel_sidebar__badge--sidebar-section-header-update), [data-qa="mention_badge"], .c-mention_badge'
  )
  for (const b of badges) {
    if (!isVisible(b)) continue
    const n = parseInt((b.textContent ?? '').replace(/[^\d]/g, ''), 10)
    mentions += Number.isFinite(n) && n > 0 ? n : 1
  }
  const unreadChannel = document.querySelector(
    '.p-channel_sidebar__channel--unread, [data-qa*="channel_sidebar_name"][data-qa-channel-sidebar-unread="true"], [data-sidebar-link-unread="true"]'
  )
  // Slack prefixes the title with "*" (unread) or "!" (mentions) in some versions.
  const t = document.title.trim()
  const unread = mentions > 0 || !!unreadChannel || t.startsWith('*') || t.startsWith('!')
  return { unread, mentions }
}

function reportUnread() {
  const info = readUnread()
  const key = `${info.unread}:${info.mentions}`
  if (key === lastUnread) return
  lastUnread = key
  ipcRenderer.send(IPC.slackUnread, info)
}

// ---------------------------------------------------------------------------------------------
// Workspace icon and user avatar for the rails (best effort)
// ---------------------------------------------------------------------------------------------

let lastPageInfo = ''

/** Image URL of an <img> inside `el`, or of its CSS background image (Slack draws team icons that way). */
function imageUrl(el: Element | null): string | undefined {
  if (!el) return undefined
  const img = el instanceof HTMLImageElement ? el : el.querySelector('img')
  if (img?.src) return img.src
  const bg = (el as HTMLElement).style?.backgroundImage || getComputedStyle(el).backgroundImage
  return bg.match(/url\(["']?([^"')]+)/)?.[1]
}

function reportPageInfo() {
  const info: SlackPageInfo = {
    teamIcon: imageUrl(
      document.querySelector('[data-qa="account_switcher_team_icon"] [data-qa="team-icon"], [data-qa="team-icon"], [data-qa="team-menu-trigger"]')
    ),
    userAvatar: imageUrl(document.querySelector('[data-qa="user-button"] img, [data-qa="user_avatar"] img'))
  }
  const key = JSON.stringify(info)
  if (key === lastPageInfo || (!info.teamIcon && !info.userAvatar)) return
  lastPageInfo = key
  ipcRenderer.send(IPC.slackPageInfo, info)
}

setInterval(() => {
  reportGuardStatus()
  reportUnread()
  reportPageInfo()
}, 2500)

// ---------------------------------------------------------------------------------------------
// Notifications: prefix titles with the account label; clicking one switches to this account.
// Must run in the page's own world, before Slack's scripts.
// ---------------------------------------------------------------------------------------------

try {
  contextBridge.executeInMainWorld({
    func: () => {
      const Orig = window.Notification
      if (!Orig || (Orig as unknown as { __sa?: boolean }).__sa) return
      const labelled = (title: string) => {
        const label = document.documentElement?.dataset.saLabel
        return label ? `[${label}] ${title}` : title
      }
      const Wrapped = function (this: unknown, title: string, options?: NotificationOptions) {
        const n = new Orig(labelled(String(title)), options)
        n.addEventListener('click', () => window.postMessage({ __saNotificationClick: true }, location.origin))
        return n
      } as unknown as typeof Notification
      Object.defineProperty(Wrapped, 'permission', { get: () => Orig.permission })
      Object.defineProperty(Wrapped, 'maxActions', { get: () => (Orig as unknown as { maxActions?: number }).maxActions })
      Wrapped.requestPermission = Orig.requestPermission.bind(Orig)
      Wrapped.prototype = Orig.prototype
      ;(Wrapped as unknown as { __sa: boolean }).__sa = true
      window.Notification = Wrapped
    }
  })
} catch (err) {
  console.warn('[slack-accounts] could not wrap notifications', err)
}

// ---------------------------------------------------------------------------------------------
// Passkeys / security keys: Electron has no WebAuthn UI and can't use iCloud Keychain passkeys,
// so requests would hang forever (e.g. Google's "Use your passkey" step spins and counts as
// failed attempts). Report the API as unavailable and make any request fail at once, the same as
// pressing Cancel in Chrome, so sign-in pages offer their other verification methods.
// ---------------------------------------------------------------------------------------------

try {
  contextBridge.executeInMainWorld({
    func: () => {
      const creds = navigator.credentials as (CredentialsContainer & { __saNoWebAuthn?: boolean }) | undefined
      if (creds && !creds.__saNoWebAuthn) {
        const get = creds.get.bind(creds)
        const create = creds.create.bind(creds)
        const unsupported = () =>
          Promise.reject(new DOMException('Passkeys and security keys are not supported in this app.', 'NotAllowedError'))
        creds.get = (opts?: CredentialRequestOptions) => (opts && 'publicKey' in opts ? unsupported() : get(opts))
        creds.create = (opts?: CredentialCreationOptions) => (opts && 'publicKey' in opts ? unsupported() : create(opts))
        creds.__saNoWebAuthn = true
      }
      try {
        delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential
      } catch {
        /* not configurable: requests still fail fast above */
      }
    }
  })
} catch (err) {
  console.warn('[slack-accounts] could not disable passkeys', err)
}

window.addEventListener('message', (e) => {
  if (e.source === window && e.origin === location.origin && e.data && e.data.__saNotificationClick === true) {
    ipcRenderer.send(IPC.slackNotificationClick)
  }
})
