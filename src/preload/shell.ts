import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type ShellApi, type ShellState, type UiCommand } from '../shared/types'

const api: ShellApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),
  onState: (cb) => {
    const h = (_e: IpcRendererEvent, s: ShellState) => cb(s)
    ipcRenderer.on(IPC.stateChanged, h)
    return () => ipcRenderer.removeListener(IPC.stateChanged, h)
  },
  onUiCommand: (cb) => {
    const h = (_e: IpcRendererEvent, c: UiCommand) => cb(c)
    ipcRenderer.on(IPC.uiCommand, h)
    return () => ipcRenderer.removeListener(IPC.uiCommand, h)
  },
  addWorkspace: (input) => ipcRenderer.invoke(IPC.addWorkspace, input),
  updateWorkspace: (id, input) => ipcRenderer.invoke(IPC.updateWorkspace, id, input),
  reorderWorkspaces: (ids) => ipcRenderer.invoke(IPC.reorderWorkspaces, ids),
  activateWorkspace: (id) => ipcRenderer.invoke(IPC.activateWorkspace, id),
  addAccount: (workspaceId, input) => ipcRenderer.invoke(IPC.addAccount, workspaceId, input),
  updateAccount: (id, input) => ipcRenderer.invoke(IPC.updateAccount, id, input),
  reorderAccounts: (workspaceId, ids) => ipcRenderer.invoke(IPC.reorderAccounts, workspaceId, ids),
  activateAccount: (id) => ipcRenderer.invoke(IPC.activateAccount, id),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  setOverlay: (open) => ipcRenderer.invoke(IPC.setOverlay, open),
  showWorkspaceMenu: (id) => ipcRenderer.invoke(IPC.workspaceMenu, id),
  showAccountMenu: (id) => ipcRenderer.invoke(IPC.accountMenu, id)
}

contextBridge.exposeInMainWorld('shell', api)
