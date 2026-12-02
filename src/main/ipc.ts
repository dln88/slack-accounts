import { randomUUID } from 'node:crypto'
import { ipcMain, Menu, type IpcMainInvokeEvent, type WebContents } from 'electron'
import * as ops from '../shared/configOps'
import { isSlackUrl } from '../shared/urls'
import { IPC, type AccountInput, type GuardStatus, type Settings, type SlackPageInfo, type UiCommand, type WorkspaceInput } from '../shared/types'
import type { ConfigStore } from './config'
import type { AccountViews } from './views'

export interface IpcDeps {
  store: ConfigStore
  views: AccountViews
  shellContents: () => WebContents
  broadcast(): void
  ui(cmd: UiCommand): void
  confirmRemoveWorkspace(id: string): Promise<void>
  confirmRemoveAccount(id: string): Promise<void>
  focusWindow(): void
}

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100
const GUARD_STATUSES: GuardStatus[] = ['active', 'missing', 'off', 'unknown']

export function registerIpc(d: IpcDeps): void {
  /** Shell-only handler: rejects calls from anything but the shell UI. */
  const shellHandle = (channel: string, fn: (...args: any[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (e.sender !== d.shellContents()) throw new Error('Forbidden')
      return fn(...args)
    })

  shellHandle(IPC.getState, () => ({
    config: d.store.get(),
    runtime: d.views.runtimeSnapshot(),
    overlayOpen: d.views.isOverlayOpen()
  }))
  shellHandle(IPC.addWorkspace, (input: WorkspaceInput) => {
    const id = randomUUID()
    d.store.update((c) => ops.addWorkspace(c, input, id))
    return id
  })
  shellHandle(IPC.updateWorkspace, (id: string, input: WorkspaceInput) => {
    if (!isId(id)) throw new Error('Bad id')
    const before = d.store.get().workspaces.find((w) => w.id === id)?.url
    const cfg = d.store.update((c) => ops.updateWorkspace(c, id, input))
    // A changed URL only takes effect in fresh views.
    if (before !== cfg.workspaces.find((w) => w.id === id)?.url) {
      for (const a of ops.accountsOf(cfg, id)) d.views.destroy(a.id)
      d.views.sync()
    }
  })
  shellHandle(IPC.reorderWorkspaces, (ids: string[]) => {
    if (!Array.isArray(ids) || !ids.every(isId)) throw new Error('Bad ids')
    d.store.update((c) => ops.reorderWorkspaces(c, ids))
  })
  shellHandle(IPC.activateWorkspace, (id: string) => {
    if (!isId(id)) throw new Error('Bad id')
    d.store.update((c) => ops.activateWorkspace(c, id))
  })
  shellHandle(IPC.addAccount, (workspaceId: string, input: AccountInput) => {
    if (!isId(workspaceId)) throw new Error('Bad id')
    d.store.update((c) => ops.addAccount(c, workspaceId, input, randomUUID()))
  })
  shellHandle(IPC.updateAccount, (id: string, input: AccountInput) => {
    if (!isId(id)) throw new Error('Bad id')
    d.store.update((c) => ops.updateAccount(c, id, input))
  })
  shellHandle(IPC.reorderAccounts, (workspaceId: string, ids: string[]) => {
    if (!isId(workspaceId) || !Array.isArray(ids) || !ids.every(isId)) throw new Error('Bad ids')
    d.store.update((c) => ops.reorderAccounts(c, workspaceId, ids))
  })
  shellHandle(IPC.activateAccount, (id: string) => {
    if (!isId(id)) throw new Error('Bad id')
    // Opening a suspended account resumes it.
    d.store.update((c) => ops.activateAccount(ops.patchAccount(c, id, { suspended: false }), id))
  })
  shellHandle(IPC.updateSettings, (patch: Partial<Settings>) => {
    d.store.update((c) => ops.updateSettings(c, patch ?? {}))
  })
  shellHandle(IPC.setOverlay, (open: boolean) => {
    d.views.setOverlay(open === true)
    d.broadcast()
  })
  shellHandle(IPC.workspaceMenu, (id: string) => {
    const ws = d.store.get().workspaces.find((w) => w.id === id)
    if (!ws) return
    Menu.buildFromTemplate([
      { label: 'Edit Workspace…', click: () => d.ui({ type: 'editWorkspace', id }) },
      { label: 'Add Account…', click: () => d.ui({ type: 'addAccount', workspaceId: id }) },
      { type: 'separator' },
      { label: 'Remove Workspace…', click: () => void d.confirmRemoveWorkspace(id) }
    ]).popup()
  })
  shellHandle(IPC.accountMenu, (id: string) => {
    const acc = d.store.get().accounts.find((a) => a.id === id)
    if (!acc) return
    Menu.buildFromTemplate([
      { label: 'Edit Account…', click: () => d.ui({ type: 'editAccount', id }) },
      { label: 'Reload', enabled: !acc.suspended, click: () => d.views.reload(id) },
      acc.suspended
        ? { label: 'Resume', click: () => d.store.update((c) => ops.patchAccount(c, id, { suspended: false })) }
        : {
            label: 'Suspend (frees memory, no notifications)',
            click: () => d.store.update((c) => ops.patchAccount(c, id, { suspended: true }))
          },
      { type: 'separator' },
      { label: 'Remove Account…', click: () => void d.confirmRemoveAccount(id) }
    ]).popup()
  })

  // ---- Slack view preload -> main. Each message is tied to the sending view's account. ----

  const slackAccount = (sender: WebContents): string => {
    const id = d.views.accountIdFor(sender)
    if (!id) throw new Error('Unknown sender')
    return id
  }

  ipcMain.handle(IPC.slackHello, (e) => d.views.identityFor(slackAccount(e.sender)))

  ipcMain.on(IPC.slackGuardStatus, (e, status: GuardStatus) => {
    const id = d.views.accountIdFor(e.sender)
    if (id && GUARD_STATUSES.includes(status)) d.views.setGuardStatus(id, status)
  })

  ipcMain.on(IPC.slackUnread, (e, info: { unread: unknown; mentions: unknown }) => {
    const id = d.views.accountIdFor(e.sender)
    if (!id) return
    const mentions = typeof info?.mentions === 'number' && Number.isFinite(info.mentions) ? Math.max(0, Math.min(9999, info.mentions)) : 0
    d.views.setUnread(id, { unread: info?.unread === true, mentions })
  })

  ipcMain.on(IPC.slackPageInfo, (e, info: SlackPageInfo) => {
    const id = d.views.accountIdFor(e.sender)
    if (!id) return
    const cfg = d.store.get()
    const acc = cfg.accounts.find((a) => a.id === id)
    const ws = acc && cfg.workspaces.find((w) => w.id === acc.workspaceId)
    if (!acc || !ws) return
    const ok = (u: unknown): u is string => typeof u === 'string' && u.length < 2000 && isSlackUrl(u)
    if (ok(info?.teamIcon) && ws.icon !== info.teamIcon) d.store.update((c) => ops.setWorkspaceIcon(c, ws.id, info.teamIcon!))
    if (ok(info?.userAvatar) && acc.avatar !== info.userAvatar) d.store.update((c) => ops.patchAccount(c, id, { avatar: info.userAvatar }))
  })

  ipcMain.on(IPC.slackSendConfirmed, (e) => {
    const id = d.views.accountIdFor(e.sender)
    if (id) d.views.sendConfirmedKeystroke(id)
  })

  ipcMain.on(IPC.slackNotificationClick, (e) => {
    const id = d.views.accountIdFor(e.sender)
    if (!id) return
    d.focusWindow()
    d.store.update((c) => ops.activateAccount(c, id))
  })
}
