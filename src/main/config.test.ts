import { mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addWorkspace, defaultConfig } from '../shared/configOps'
import { ConfigStore, loadConfig, saveConfig } from './config'

const tmp = () => mkdtempSync(join(tmpdir(), 'sa-config-'))

describe('config file', () => {
  it('returns defaults when there is no file', () => {
    expect(loadConfig(join(tmp(), 'config.json'))).toEqual(defaultConfig())
  })

  it('saves atomically, readable only by the user, and loads back', () => {
    const file = join(tmp(), 'nested', 'config.json')
    const cfg = addWorkspace(defaultConfig(), { name: 'Acme', url: 'acme' }, 'w1')
    saveConfig(file, cfg)
    expect(existsSync(`${file}.tmp`)).toBe(false)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(loadConfig(file)).toEqual(cfg)
  })

  it('keeps a corrupt file aside and starts fresh', () => {
    const file = join(tmp(), 'config.json')
    writeFileSync(file, '{ not json')
    expect(loadConfig(file)).toEqual(defaultConfig())
    expect(readFileSync(`${file}.bad`, 'utf8')).toBe('{ not json')
  })

  it('store persists updates and notifies listeners', () => {
    const file = join(tmp(), 'config.json')
    const store = new ConfigStore(file)
    let calls = 0
    store.onChange(() => calls++)
    store.update((c) => addWorkspace(c, { name: 'Acme', url: 'acme' }, 'w1'))
    store.update((c) => c) // no-op: no write, no notification
    expect(calls).toBe(1)
    expect(new ConfigStore(file).get().workspaces[0].name).toBe('Acme')
  })
})
