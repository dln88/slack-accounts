import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { accountsOf } from '../shared/configOps'
import type { Config, UiCommand } from '../shared/types'

export interface MenuActions {
  activateWorkspace(id: string): void
  activateAccount(id: string): void
  ui(cmd: UiCommand): void
  reloadActive(): void
  goBack(): void
  goForward(): void
  zoom(delta: number | null): void
  toggleSlackDevTools(): void
  toggleShellDevTools(): void
}

/**
 * Shortcuts: Ctrl+Cmd+1…9 switches workspace, Ctrl+Option+1…9 switches account in the current
 * workspace. Neither combination is used by Slack's own keyboard shortcuts.
 */
export function buildAppMenu(cfg: Config, a: MenuActions, isDev: boolean): void {
  const activeWs = cfg.workspaces.find((w) => w.id === cfg.active.workspaceId)
  const accounts = activeWs ? accountsOf(cfg, activeWs.id) : []

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: () => a.ui({ type: 'settings' }) },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    // Required on macOS for Cmd+C / Cmd+V / Cmd+Z to work inside the Slack views.
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Reload', accelerator: 'Cmd+R', click: () => a.reloadActive() },
        { label: 'Back', accelerator: 'Cmd+[', click: () => a.goBack() },
        { label: 'Forward', accelerator: 'Cmd+]', click: () => a.goForward() },
        { type: 'separator' },
        { label: 'Actual Size', accelerator: 'Cmd+0', click: () => a.zoom(null) },
        { label: 'Zoom In', accelerator: 'Cmd+Plus', click: () => a.zoom(0.5) },
        { label: 'Zoom Out', accelerator: 'Cmd+-', click: () => a.zoom(-0.5) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev
          ? ([
              { type: 'separator' },
              { label: 'Slack Developer Tools', accelerator: 'Alt+Cmd+I', click: () => a.toggleSlackDevTools() },
              { label: 'Shell Developer Tools', accelerator: 'Alt+Cmd+J', click: () => a.toggleShellDevTools() }
            ] as MenuItemConstructorOptions[])
          : [])
      ]
    },
    {
      label: 'Workspace',
      submenu: [
        ...cfg.workspaces.map(
          (w, i): MenuItemConstructorOptions => ({
            label: w.name,
            type: 'radio',
            checked: w.id === cfg.active.workspaceId,
            accelerator: i < 9 ? `Ctrl+Cmd+${i + 1}` : undefined,
            click: () => a.activateWorkspace(w.id)
          })
        ),
        ...(cfg.workspaces.length ? ([{ type: 'separator' }] as MenuItemConstructorOptions[]) : []),
        { label: 'Add Workspace…', click: () => a.ui({ type: 'addWorkspace' }) },
        ...(activeWs
          ? ([{ label: `Edit ${activeWs.name}…`, click: () => a.ui({ type: 'editWorkspace', id: activeWs.id }) }] as MenuItemConstructorOptions[])
          : [])
      ]
    },
    {
      label: 'Account',
      submenu: [
        ...accounts.map(
          (acc, i): MenuItemConstructorOptions => ({
            label: acc.label + (acc.suspended ? ' (suspended)' : ''),
            type: 'radio',
            checked: acc.id === cfg.active.accountId,
            accelerator: i < 9 ? `Ctrl+Alt+${i + 1}` : undefined,
            click: () => a.activateAccount(acc.id)
          })
        ),
        ...(accounts.length ? ([{ type: 'separator' }] as MenuItemConstructorOptions[]) : []),
        {
          label: 'Add Account…',
          enabled: !!activeWs,
          click: () => activeWs && a.ui({ type: 'addAccount', workspaceId: activeWs.id })
        },
        ...(cfg.active.accountId
          ? ([{ label: 'Edit Account…', click: () => a.ui({ type: 'editAccount', id: cfg.active.accountId! }) }] as MenuItemConstructorOptions[])
          : [])
      ]
    },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
