import { describe, expect, it } from 'vitest'
import * as ops from './configOps'
import type { AccountInput } from './types'

const acc = (label: string, color = '#E5484D'): AccountInput => ({ label, color, guard: 'afterSwitch' })

function sample() {
  let c = ops.defaultConfig()
  c = ops.addWorkspace(c, { name: 'Acme', url: 'acme' }, 'w1')
  c = ops.addAccount(c, 'w1', acc('Main'), 'a1')
  c = ops.addAccount(c, 'w1', acc('Alt', '#0090FF'), 'a2')
  c = ops.addWorkspace(c, { name: 'Globex', url: 'https://globex.slack.com/messages' }, 'w2')
  c = ops.addAccount(c, 'w2', acc('Sam'), 'a3')
  return c
}

describe('workspaces and accounts', () => {
  it('normalizes workspace URLs and gives each account its own partition', () => {
    const c = sample()
    expect(c.workspaces.map((w) => w.url)).toEqual(['https://acme.slack.com/', 'https://globex.slack.com/'])
    expect(new Set(c.accounts.map((a) => a.partition)).size).toBe(3)
    expect(c.accounts[0].partition).toBe('persist:acct-a1')
  })

  it('activates the newly added account', () => {
    expect(sample().active).toEqual({ workspaceId: 'w2', accountId: 'a3' })
  })

  it('switching workspace reopens the account last used there', () => {
    let c = sample()
    c = ops.activateAccount(c, 'a2')
    c = ops.activateWorkspace(c, 'w2')
    expect(c.active.accountId).toBe('a3')
    c = ops.activateWorkspace(c, 'w1')
    expect(c.active.accountId).toBe('a2')
  })

  it('removing the active account falls back to another in the same workspace', () => {
    let c = ops.activateAccount(sample(), 'a2')
    c = ops.removeAccount(c, 'a2')
    expect(c.active).toEqual({ workspaceId: 'w1', accountId: 'a1' })
    expect(c.lastAccountByWorkspace.w1).toBe('a1')
  })

  it('removing a workspace removes its accounts and moves to another workspace', () => {
    let c = ops.activateAccount(sample(), 'a1')
    c = ops.removeWorkspace(c, 'w1')
    expect(c.accounts.map((a) => a.id)).toEqual(['a3'])
    expect(c.active).toEqual({ workspaceId: 'w2', accountId: 'a3' })
  })

  it('reorders accounts within one workspace only', () => {
    const c = ops.reorderAccounts(sample(), 'w1', ['a2', 'a1'])
    expect(c.accounts.map((a) => a.id)).toEqual(['a2', 'a1', 'a3'])
  })

  it('reorders workspaces', () => {
    expect(ops.reorderWorkspaces(sample(), ['w2', 'w1']).workspaces.map((w) => w.id)).toEqual(['w2', 'w1'])
  })

  it('rejects bad input with readable messages', () => {
    const c = sample()
    expect(() => ops.addWorkspace(c, { name: 'X', url: 'example.com' }, 'w9')).toThrow(/Slack workspace URL/)
    expect(() => ops.addAccount(c, 'w1', { label: ' ', color: '#E5484D', guard: 'off' }, 'a9')).toThrow(/label/)
    expect(() => ops.addAccount(c, 'w1', { label: 'X', color: 'red', guard: 'off' }, 'a9')).toThrow(/color/)
    expect(() => ops.addAccount(c, 'nope', acc('X'), 'a9')).toThrow(/not found/)
  })
})

describe('normalizeConfig', () => {
  it('round-trips a valid config', () => {
    const c = sample()
    expect(ops.normalizeConfig(JSON.parse(JSON.stringify(c)))).toEqual(c)
  })

  it('drops accounts whose workspace is missing and repairs active', () => {
    const raw = JSON.parse(JSON.stringify(sample()))
    raw.accounts.push({ id: 'ghost', workspaceId: 'gone', label: 'Ghost', color: '#000000', guard: 'off' })
    raw.active = { workspaceId: 'gone', accountId: 'ghost' }
    const c = ops.normalizeConfig(raw)
    expect(c.accounts.some((a) => a.id === 'ghost')).toBe(false)
    expect(c.active.workspaceId).toBe('w1')
  })

  it('ignores a tampered partition and derives it from the id', () => {
    const raw = JSON.parse(JSON.stringify(sample()))
    raw.accounts[0].partition = 'persist:acct-a2'
    expect(ops.normalizeConfig(raw).accounts[0].partition).toBe('persist:acct-a1')
  })

  it('returns defaults for garbage', () => {
    expect(ops.normalizeConfig('nope')).toEqual(ops.defaultConfig())
    expect(ops.normalizeConfig(null)).toEqual(ops.defaultConfig())
  })

  it('validates settings', () => {
    const c = ops.updateSettings(sample(), { afterSwitchWindowMs: -5, sendKey: 'modEnter', ssoHosts: ['ok.example.com', 'bad host/'] })
    expect(c.settings.afterSwitchWindowMs).toBe(ops.DEFAULT_SETTINGS.afterSwitchWindowMs)
    expect(c.settings.sendKey).toBe('modEnter')
    expect(c.settings.ssoHosts).toEqual(['ok.example.com'])
  })
})
