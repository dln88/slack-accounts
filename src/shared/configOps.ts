import { isHexColor, nextColor } from './colors'
import { DEFAULT_SSO_HOSTS, normalizeWorkspaceUrl } from './urls'
import type { Account, AccountInput, Config, GuardMode, Settings, Workspace, WorkspaceInput } from './types'

export const DEFAULT_SETTINGS: Settings = {
  sendKey: 'enter',
  afterSwitchWindowMs: 2 * 60 * 1000,
  ssoHosts: DEFAULT_SSO_HOSTS
}

export function defaultConfig(): Config {
  return {
    version: 1,
    workspaces: [],
    accounts: [],
    active: { workspaceId: null, accountId: null },
    lastAccountByWorkspace: {},
    windowBounds: { width: 1280, height: 820 },
    settings: { ...DEFAULT_SETTINGS, ssoHosts: [...DEFAULT_SSO_HOSTS] }
  }
}

const GUARD_MODES: GuardMode[] = ['off', 'afterSwitch', 'always']
const MAX_TEXT = 80

export class ConfigError extends Error {}

function str(v: unknown, max = 500): string | null {
  return typeof v === 'string' && v.length <= max ? v : null
}

function cleanName(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : ''
  return s
}

/** Validate untrusted JSON (from disk) into a Config, dropping anything malformed. */
export function normalizeConfig(raw: unknown): Config {
  const base = defaultConfig()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Record<string, unknown>

  const workspaces: Workspace[] = []
  if (Array.isArray(r.workspaces)) {
    for (const w of r.workspaces as Record<string, unknown>[]) {
      const id = str(w?.id, 100)
      const url = typeof w?.url === 'string' ? normalizeWorkspaceUrl(w.url) : null
      const name = cleanName(w?.name)
      if (!id || !url || !name || workspaces.some((x) => x.id === id)) continue
      const icon = str(w.icon, 2000)
      workspaces.push({ id, name, url, ...(icon && icon.startsWith('https://') ? { icon } : {}) })
    }
  }

  const accounts: Account[] = []
  if (Array.isArray(r.accounts)) {
    for (const a of r.accounts as Record<string, unknown>[]) {
      const id = str(a?.id, 100)
      const workspaceId = str(a?.workspaceId, 100)
      const label = cleanName(a?.label)
      if (!id || !workspaceId || !label) continue
      if (!workspaces.some((w) => w.id === workspaceId) || accounts.some((x) => x.id === id)) continue
      const color = typeof a.color === 'string' && isHexColor(a.color) ? a.color : nextColor(accounts.map((x) => x.color))
      const guard = GUARD_MODES.includes(a.guard as GuardMode) ? (a.guard as GuardMode) : 'afterSwitch'
      const avatar = str(a.avatar, 2000)
      accounts.push({
        id,
        workspaceId,
        label,
        color,
        partition: partitionFor(id),
        guard,
        ...(avatar && avatar.startsWith('https://') ? { avatar } : {}),
        ...(a.suspended === true ? { suspended: true } : {})
      })
    }
  }

  const s = (r.settings ?? {}) as Record<string, unknown>
  const settings: Settings = {
    sendKey: s.sendKey === 'modEnter' ? 'modEnter' : 'enter',
    afterSwitchWindowMs:
      typeof s.afterSwitchWindowMs === 'number' && s.afterSwitchWindowMs >= 0 && s.afterSwitchWindowMs <= 60 * 60 * 1000
        ? s.afterSwitchWindowMs
        : DEFAULT_SETTINGS.afterSwitchWindowMs,
    ssoHosts: Array.isArray(s.ssoHosts)
      ? (s.ssoHosts as unknown[]).filter((h): h is string => typeof h === 'string' && /^[a-z0-9.-]+$/i.test(h)).slice(0, 50)
      : [...DEFAULT_SSO_HOSTS]
  }

  const wb = (r.windowBounds ?? {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined)
  const windowBounds = {
    width: Math.max(800, num(wb.width) ?? base.windowBounds.width),
    height: Math.max(560, num(wb.height) ?? base.windowBounds.height),
    ...(num(wb.x) !== undefined && num(wb.y) !== undefined ? { x: num(wb.x), y: num(wb.y) } : {})
  }

  const lastAccountByWorkspace: Record<string, string> = {}
  if (r.lastAccountByWorkspace && typeof r.lastAccountByWorkspace === 'object') {
    for (const [wsId, accId] of Object.entries(r.lastAccountByWorkspace as Record<string, unknown>)) {
      if (accounts.some((a) => a.id === accId && a.workspaceId === wsId)) lastAccountByWorkspace[wsId] = accId as string
    }
  }

  const cfg: Config = {
    version: 1,
    workspaces,
    accounts,
    active: { workspaceId: null, accountId: null },
    lastAccountByWorkspace,
    windowBounds,
    settings
  }
  const act = (r.active ?? {}) as Record<string, unknown>
  return fixActive(cfg, typeof act.workspaceId === 'string' ? act.workspaceId : null, typeof act.accountId === 'string' ? act.accountId : null)
}

export function partitionFor(accountId: string): string {
  return `persist:acct-${accountId}`
}

export function accountsOf(cfg: Config, workspaceId: string): Account[] {
  return cfg.accounts.filter((a) => a.workspaceId === workspaceId)
}

/** Make `active` point at something that exists, preferring the requested ids. */
export function fixActive(cfg: Config, workspaceId: string | null, accountId: string | null): Config {
  let ws = cfg.workspaces.find((w) => w.id === workspaceId) ?? null
  let acc = cfg.accounts.find((a) => a.id === accountId) ?? null
  if (acc && (!ws || acc.workspaceId !== ws.id)) ws = cfg.workspaces.find((w) => w.id === acc!.workspaceId) ?? null
  if (!ws) ws = cfg.workspaces[0] ?? null
  if (ws && (!acc || acc.workspaceId !== ws.id)) {
    const list = accountsOf(cfg, ws.id)
    acc = list.find((a) => a.id === cfg.lastAccountByWorkspace[ws!.id]) ?? list[0] ?? null
  }
  const next = { ...cfg, active: { workspaceId: ws?.id ?? null, accountId: acc?.id ?? null } }
  if (ws && acc) next.lastAccountByWorkspace = { ...cfg.lastAccountByWorkspace, [ws.id]: acc.id }
  return next
}

function requireWorkspace(cfg: Config, id: string): Workspace {
  const ws = cfg.workspaces.find((w) => w.id === id)
  if (!ws) throw new ConfigError('Workspace not found')
  return ws
}

function requireAccount(cfg: Config, id: string): Account {
  const acc = cfg.accounts.find((a) => a.id === id)
  if (!acc) throw new ConfigError('Account not found')
  return acc
}

function validWorkspaceInput(input: WorkspaceInput): WorkspaceInput {
  const name = cleanName(input?.name)
  const url = typeof input?.url === 'string' ? normalizeWorkspaceUrl(input.url) : null
  if (!name) throw new ConfigError('Enter a workspace name.')
  if (!url) throw new ConfigError('Enter a Slack workspace URL, like acme.slack.com.')
  return { name, url }
}

function validAccountInput(input: AccountInput): AccountInput {
  const label = cleanName(input?.label)
  if (!label) throw new ConfigError('Enter a label for this account.')
  if (typeof input.color !== 'string' || !isHexColor(input.color)) throw new ConfigError('Pick a color.')
  if (!GUARD_MODES.includes(input.guard)) throw new ConfigError('Pick a send guard mode.')
  return { label, color: input.color, guard: input.guard }
}

export function addWorkspace(cfg: Config, input: WorkspaceInput, id: string): Config {
  const v = validWorkspaceInput(input)
  return fixActive({ ...cfg, workspaces: [...cfg.workspaces, { id, ...v }] }, id, null)
}

export function updateWorkspace(cfg: Config, id: string, input: WorkspaceInput): Config {
  requireWorkspace(cfg, id)
  const v = validWorkspaceInput(input)
  return {
    ...cfg,
    workspaces: cfg.workspaces.map((w) => (w.id === id ? { ...w, ...v, ...(w.url !== v.url ? { icon: undefined } : {}) } : w))
  }
}

export function setWorkspaceIcon(cfg: Config, id: string, icon: string): Config {
  return { ...cfg, workspaces: cfg.workspaces.map((w) => (w.id === id ? { ...w, icon } : w)) }
}

export function removeWorkspace(cfg: Config, id: string): Config {
  requireWorkspace(cfg, id)
  const last = { ...cfg.lastAccountByWorkspace }
  delete last[id]
  const next: Config = {
    ...cfg,
    workspaces: cfg.workspaces.filter((w) => w.id !== id),
    accounts: cfg.accounts.filter((a) => a.workspaceId !== id),
    lastAccountByWorkspace: last
  }
  return fixActive(next, cfg.active.workspaceId === id ? null : cfg.active.workspaceId, cfg.active.accountId)
}

/** Reorder using `ids`; ids that don't exist are ignored, missing ones keep their relative order at the end. */
function reorder<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const pos = new Map(ids.map((id, i) => [id, i]))
  return [...items].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity))
}

export function reorderWorkspaces(cfg: Config, ids: string[]): Config {
  return { ...cfg, workspaces: reorder(cfg.workspaces, ids) }
}

export function addAccount(cfg: Config, workspaceId: string, input: AccountInput, id: string): Config {
  requireWorkspace(cfg, workspaceId)
  const v = validAccountInput(input)
  const acc: Account = { id, workspaceId, partition: partitionFor(id), ...v }
  return fixActive({ ...cfg, accounts: [...cfg.accounts, acc] }, workspaceId, id)
}

export function updateAccount(cfg: Config, id: string, input: AccountInput): Config {
  requireAccount(cfg, id)
  const v = validAccountInput(input)
  return { ...cfg, accounts: cfg.accounts.map((a) => (a.id === id ? { ...a, ...v } : a)) }
}

export function patchAccount(cfg: Config, id: string, patch: Partial<Pick<Account, 'avatar' | 'suspended'>>): Config {
  return { ...cfg, accounts: cfg.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) }
}

export function removeAccount(cfg: Config, id: string): Config {
  const acc = requireAccount(cfg, id)
  const last = { ...cfg.lastAccountByWorkspace }
  if (last[acc.workspaceId] === id) delete last[acc.workspaceId]
  const next: Config = { ...cfg, accounts: cfg.accounts.filter((a) => a.id !== id), lastAccountByWorkspace: last }
  return fixActive(next, cfg.active.workspaceId, cfg.active.accountId === id ? null : cfg.active.accountId)
}

/** Reorder the accounts of one workspace, keeping other workspaces' accounts in place. */
export function reorderAccounts(cfg: Config, workspaceId: string, ids: string[]): Config {
  const mine = reorder(accountsOf(cfg, workspaceId), ids)
  let i = 0
  return { ...cfg, accounts: cfg.accounts.map((a) => (a.workspaceId === workspaceId ? mine[i++] : a)) }
}

export function activateWorkspace(cfg: Config, id: string): Config {
  requireWorkspace(cfg, id)
  return fixActive(cfg, id, null)
}

export function activateAccount(cfg: Config, id: string): Config {
  const acc = requireAccount(cfg, id)
  return fixActive(cfg, acc.workspaceId, id)
}

export function updateSettings(cfg: Config, patch: Partial<Settings>): Config {
  const merged = normalizeConfig({ ...cfg, settings: { ...cfg.settings, ...patch } })
  return { ...cfg, settings: merged.settings }
}
