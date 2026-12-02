import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { defaultConfig, normalizeConfig } from '../shared/configOps'
import type { Config } from '../shared/types'

/** Load config.json; a corrupt file is kept as config.json.bad and replaced by defaults. */
export function loadConfig(file: string): Config {
  if (!existsSync(file)) return defaultConfig()
  try {
    return normalizeConfig(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    try {
      copyFileSync(file, `${file}.bad`)
    } catch {
      /* ignore */
    }
    return defaultConfig()
  }
}

/** Write atomically: a crash mid-write never leaves a half-written config.json. */
export function saveConfig(file: string, cfg: Config): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}

export class ConfigStore {
  private cfg: Config
  private listeners = new Set<(cfg: Config, prev: Config) => void>()

  constructor(private readonly file: string) {
    this.cfg = loadConfig(file)
  }

  get(): Config {
    return this.cfg
  }

  /** Apply a pure update, persist it, and notify listeners. */
  update(fn: (cfg: Config) => Config): Config {
    const prev = this.cfg
    const next = fn(prev)
    if (next === prev) return prev
    this.cfg = next
    saveConfig(this.file, next)
    for (const l of this.listeners) l(next, prev)
    return next
  }

  onChange(l: (cfg: Config, prev: Config) => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
}
