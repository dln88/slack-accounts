import { app, BrowserWindow, dialog, session as electronSession } from 'electron'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import * as ops from '../shared/configOps'
import { IPC, type ShellState, type UiCommand } from '../shared/types'
import { ConfigStore } from './config'
import { registerIpc } from './ipc'
import { buildAppMenu } from './menu'
import { chromeUserAgent } from './session'
import { handleShellProtocol, registerShellScheme, SHELL_URL } from './shellProtocol'
import { AccountViews } from './views'

const isDev = !app.isPackaged

// Dev builds keep their own profile so test sign-ins never mix with the installed app's.
if (isDev) app.setPath('userData', join(app.getPath('appData'), `${app.getName()} (dev)`))
app.userAgentFallback = chromeUserAgent()
registerShellScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let win: BrowserWindow | null = null
  let quitting = false
  let store: ConfigStore
  let views: AccountViews

  const shellState = (): ShellState => ({
    config: store.get(),
    runtime: views.runtimeSnapshot(),
    overlayOpen: views.isOverlayOpen()
  })

  const broadcast = () => {
    if (win && !win.isDestroyed()) win.webContents.send(IPC.stateChanged, shellState())
    updateDockBadge()
  }

  const updateDockBadge = () => {
    const rt = Object.values(views.runtimeSnapshot())
    const mentions = rt.reduce((n, r) => n + r.mentions, 0)
    app.dock?.setBadge(mentions > 0 ? String(mentions) : rt.some((r) => r.unread) ? '•' : '')
  }

  const ui = (cmd: UiCommand) => {
    if (!win) return
    win.show()
    win.webContents.send(IPC.uiCommand, cmd)
  }

  /** Close an account's view and wipe its stored sign-in data. */
  const purgeAccount = async (accountId: string, partition: string) => {
    views.destroy(accountId)
    const ses = electronSession.fromPartition(partition)
    await ses.clearStorageData().catch(() => {})
    await ses.clearCache().catch(() => {})
    const dir = join(app.getPath('userData'), 'Partitions', partition.replace(/^persist:/, ''))
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }

  const confirmRemoveWorkspace = async (id: string) => {
    const cfg = store.get()
    const ws = cfg.workspaces.find((w) => w.id === id)
    if (!ws || !win) return
    const accounts = ops.accountsOf(cfg, id)
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: `Remove ${ws.name}?`,
      detail: accounts.length
        ? `This signs out and deletes local data for: ${accounts.map((a) => a.label).join(', ')}. You can add them again later.`
        : 'You can add it again later.',
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return
    for (const a of accounts) await purgeAccount(a.id, a.partition)
    store.update((c) => ops.removeWorkspace(c, id))
  }

  const confirmRemoveAccount = async (id: string) => {
    const acc = store.get().accounts.find((a) => a.id === id)
    if (!acc || !win) return
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: `Remove ${acc.label}?`,
      detail: 'This signs the account out of this app and deletes its local data. You can add it again later.',
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return
    await purgeAccount(acc.id, acc.partition)
    store.update((c) => ops.removeAccount(c, id))
  }

  const rebuildMenu = () =>
    buildAppMenu(
      store.get(),
      {
        activateWorkspace: (id) => store.update((c) => ops.activateWorkspace(c, id)),
        activateAccount: (id) => store.update((c) => ops.activateAccount(ops.patchAccount(c, id, { suspended: false }), id)),
        ui,
        reloadActive: () => {
          const id = store.get().active.accountId
          if (id) views.reload(id)
        },
        goBack: () => {
          const h = views.activeWebContents()?.navigationHistory
          if (h?.canGoBack()) h.goBack()
        },
        goForward: () => {
          const h = views.activeWebContents()?.navigationHistory
          if (h?.canGoForward()) h.goForward()
        },
        zoom: (delta) => {
          const wc = views.activeWebContents()
          if (wc) wc.setZoomLevel(delta === null ? 0 : Math.max(-3, Math.min(3, wc.getZoomLevel() + delta)))
        },
        toggleSlackDevTools: () => views.activeWebContents()?.toggleDevTools(),
        toggleShellDevTools: () => win?.webContents.toggleDevTools()
      },
      isDev
    )

  const createWindow = () => {
    const b = store.get().windowBounds
    win = new BrowserWindow({
      ...b,
      minWidth: 800,
      minHeight: 560,
      show: false,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 12 },
      backgroundColor: '#1a1d21',
      webPreferences: {
        preload: join(__dirname, '../preload/shell.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    const w = win

    // The shell UI never navigates or opens windows.
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    views = new AccountViews({ window: w, getConfig: () => store.get(), onRuntimeChange: broadcast, isDev })

    const saveBounds = debounce(() => {
      if (w.isDestroyed() || w.isFullScreen() || w.isMinimized()) return
      const nb = w.getBounds()
      store.update((c) => ({ ...c, windowBounds: nb }))
    }, 500)
    w.on('resize', () => {
      views.layout()
      saveBounds()
    })
    w.on('move', saveBounds)
    w.on('focus', () => views.focusActive())
    // Like Slack: closing the window hides it so notifications keep coming. Cmd+Q quits.
    w.on('close', (e) => {
      if (!quitting) {
        e.preventDefault()
        w.hide()
      }
    })

    w.once('ready-to-show', () => {
      w.show()
      views.sync()
    })

    if (isDev && process.env['ELECTRON_RENDERER_URL']) void w.loadURL(process.env['ELECTRON_RENDERER_URL'])
    else void w.loadURL(SHELL_URL)
  }

  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  app.on('activate', () => win?.show())
  app.on('before-quit', () => {
    quitting = true
  })

  void app.whenReady().then(() => {
    handleShellProtocol(join(__dirname, '../renderer'))
    store = new ConfigStore(join(app.getPath('userData'), 'config.json'))
    createWindow()
    registerIpc({
      store,
      views,
      shellContents: () => win!.webContents,
      broadcast,
      ui,
      confirmRemoveWorkspace,
      confirmRemoveAccount,
      focusWindow: () => {
        win?.show()
        win?.focus()
      }
    })
    rebuildMenu()
    store.onChange((cfg, prev) => {
      views.sync()
      broadcast()
      // Window moves/resizes don't change the menu.
      if (cfg.windowBounds === prev.windowBounds || cfg.workspaces !== prev.workspaces || cfg.accounts !== prev.accounts) rebuildMenu()
    })
  })
}

function debounce(fn: () => void, ms: number): () => void {
  let t: NodeJS.Timeout | undefined
  return () => {
    clearTimeout(t)
    t = setTimeout(fn, ms)
  }
}
