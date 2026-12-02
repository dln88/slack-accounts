export type GuardMode = 'off' | 'afterSwitch' | 'always'

/** Which keystroke sends a message in the user's Slack preferences. */
export type SendKey = 'enter' | 'modEnter'

export interface Workspace {
  id: string
  name: string
  /** Normalized sign-in URL, e.g. https://acme.slack.com/ */
  url: string
  /** Workspace icon URL scraped from the Slack page (best effort). */
  icon?: string
}

export interface Account {
  id: string
  workspaceId: string
  label: string
  /** Hex color, e.g. #E5484D */
  color: string
  /** Electron session partition, e.g. persist:acct-<id> */
  partition: string
  guard: GuardMode
  /** Avatar URL scraped from the Slack page (best effort). */
  avatar?: string
  /** Suspended accounts have no live view and receive no notifications. */
  suspended?: boolean
}

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
}

export interface Settings {
  sendKey: SendKey
  /** How long after switching to an account the `afterSwitch` guard stays armed. */
  afterSwitchWindowMs: number
  /** Sign-in providers allowed to load inside an account view. */
  ssoHosts: string[]
}

export interface Config {
  version: 1
  /** Ordered as shown in the workspace rail. */
  workspaces: Workspace[]
  /** Ordered as shown in each workspace's account rail. */
  accounts: Account[]
  active: { workspaceId: string | null; accountId: string | null }
  lastAccountByWorkspace: Record<string, string>
  windowBounds: WindowBounds
  settings: Settings
}

export type GuardStatus = 'active' | 'missing' | 'off' | 'unknown'

export interface AccountRuntime {
  loaded: boolean
  unread: boolean
  mentions: number
  guardStatus: GuardStatus
}

export interface ShellState {
  config: Config
  runtime: Record<string, AccountRuntime>
  /** True while the shell shows a dialog and the Slack view is hidden. */
  overlayOpen: boolean
}

/** Sent to each Slack view's preload so it knows who it is. */
export interface SlackIdentity {
  accountId: string
  label: string
  color: string
  workspaceName: string
  guard: GuardMode
  sendKey: SendKey
  afterSwitchWindowMs: number
  /** Epoch ms of the last time the user switched to this account. */
  lastSwitchAt: number
}

/** Info the Slack preload scrapes from the page (all best effort). */
export interface SlackPageInfo {
  teamIcon?: string
  userAvatar?: string
}

export interface UnreadInfo {
  unread: boolean
  mentions: number
}

export type UiCommand =
  | { type: 'addWorkspace' }
  | { type: 'editWorkspace'; id: string }
  | { type: 'addAccount'; workspaceId: string }
  | { type: 'editAccount'; id: string }
  | { type: 'settings' }

export interface WorkspaceInput {
  name: string
  url: string
}

export interface AccountInput {
  label: string
  color: string
  guard: GuardMode
}

/** API exposed to the shell renderer as `window.shell`. */
export interface ShellApi {
  getState(): Promise<ShellState>
  onState(cb: (state: ShellState) => void): () => void
  onUiCommand(cb: (cmd: UiCommand) => void): () => void
  /** Resolves to the new workspace's id. */
  addWorkspace(input: WorkspaceInput): Promise<string>
  updateWorkspace(id: string, input: WorkspaceInput): Promise<void>
  reorderWorkspaces(ids: string[]): Promise<void>
  activateWorkspace(id: string): Promise<void>
  addAccount(workspaceId: string, input: AccountInput): Promise<void>
  updateAccount(id: string, input: AccountInput): Promise<void>
  reorderAccounts(workspaceId: string, ids: string[]): Promise<void>
  activateAccount(id: string): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<void>
  setOverlay(open: boolean): Promise<void>
  showWorkspaceMenu(id: string): Promise<void>
  showAccountMenu(id: string): Promise<void>
}

export const IPC = {
  // shell -> main
  getState: 'state:get',
  addWorkspace: 'workspace:add',
  updateWorkspace: 'workspace:update',
  reorderWorkspaces: 'workspace:reorder',
  activateWorkspace: 'workspace:activate',
  addAccount: 'account:add',
  updateAccount: 'account:update',
  reorderAccounts: 'account:reorder',
  activateAccount: 'account:activate',
  updateSettings: 'settings:update',
  setOverlay: 'overlay:set',
  workspaceMenu: 'menu:workspace',
  accountMenu: 'menu:account',
  // main -> shell
  stateChanged: 'state:changed',
  uiCommand: 'ui:command',
  // slack preload <-> main
  slackHello: 'slack:hello',
  slackIdentity: 'slack:identity',
  slackGuardStatus: 'slack:guard-status',
  slackUnread: 'slack:unread',
  slackPageInfo: 'slack:page-info',
  slackSendConfirmed: 'slack:send-confirmed',
  slackNotificationClick: 'slack:notification-click'
} as const
