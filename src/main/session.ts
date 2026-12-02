import { app, Notification, session as electronSession, shell, type Session, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { join, parse } from 'node:path'
import { isClientHandoffUrl, isSafeExternalUrl, isSlackUrl, navigationDecision } from '../shared/urls'

/**
 * One ordinary Chrome user agent, identical for every account. Slack refuses user agents that
 * mention Electron; this is for compatibility only and does not differ between accounts.
 */
export function chromeUserAgent(): string {
  const major = process.versions.chrome.split('.')[0]
  return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

const ALLOWED_PERMISSIONS = new Set([
  'notifications',
  'media',
  'clipboard-sanitized-write',
  'clipboard-read',
  'fullscreen',
  'speaker-selection',
  'display-capture'
])

const configured = new Set<string>()

/** Set up a partition's session once: user agent, permissions, downloads. */
export function setupSession(partition: string): Session {
  const ses = electronSession.fromPartition(partition)
  if (configured.has(partition)) return ses
  configured.add(partition)

  ses.setUserAgent(chromeUserAgent())

  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    if (permission === 'openExternal') {
      // Blocks slack:// "open in the desktop app" redirects; mailto links go to the mail app.
      const url = 'externalURL' in details ? (details.externalURL ?? '') : ''
      if (url.startsWith('mailto:')) void shell.openExternal(url)
      return callback(false)
    }
    callback(ALLOWED_PERMISSIONS.has(permission) && isSlackUrl(details.requestingUrl))
  })

  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && isSlackUrl(requestingOrigin)
  })

  ses.on('will-download', (_e, item) => {
    const savePath = uniquePath(app.getPath('downloads'), item.getFilename())
    item.setSavePath(savePath)
    item.once('done', (_ev, state) => {
      if (state !== 'completed') return
      const n = new Notification({ title: 'Download complete', body: parse(savePath).base, silent: true })
      n.on('click', () => shell.showItemInFolder(savePath))
      n.show()
    })
  })

  return ses
}

function uniquePath(dir: string, filename: string): string {
  const safe = filename.replace(/[/\\:]/g, '_') || 'download'
  const { name, ext } = parse(safe)
  let candidate = join(dir, safe)
  for (let i = 1; existsSync(candidate); i++) candidate = join(dir, `${name} (${i})${ext}`)
  return candidate
}

export function openExternal(url: string): void {
  if (isSafeExternalUrl(url)) void shell.openExternal(url)
}

/**
 * Keep Slack and sign-in pages inside the view; send every other link to the default browser.
 * Applied to account views and to the pop-out windows they open.
 */
export function applyNavigationRules(wc: WebContents, getSsoHosts: () => string[]): void {
  const guard = (e: Electron.Event<{ url: string; isMainFrame?: boolean }>) => {
    if (e.isMainFrame === false) return
    const decision = navigationDecision(wc.getURL(), e.url, getSsoHosts())
    if (decision === 'allow') return
    e.preventDefault()
    const target = new URL(e.url)
    console.log(`[navigation] ${decision === 'external' ? 'opened in browser' : 'blocked'}: ${target.protocol}//${target.host}${target.pathname}`)
    if (decision === 'external') openExternal(e.url)
  }
  wc.on('will-navigate', guard)
  wc.on('will-redirect', guard)
  wc.setWindowOpenHandler(({ url }) => {
    if (isClientHandoffUrl(url)) {
      void wc.loadURL(url)
      return { action: 'deny' }
    }
    if (url === 'about:blank' || isSlackUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1000,
          height: 760,
          autoHideMenuBar: true,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true }
        }
      }
    }
    openExternal(url)
    return { action: 'deny' }
  })
  wc.on('did-create-window', (child) => applyNavigationRules(child.webContents, getSsoHosts))
}
