import { protocol } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'

/**
 * The packaged shell UI is served from app://shell/ instead of file://, so the
 * GrantFileProtocolExtraPrivileges fuse can stay off. Registered on the default session only:
 * Slack views live in their own partitions and cannot reach it.
 */
export const SHELL_URL = 'app://shell/index.html'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2'
}

/** Must run before the app is ready. */
export function registerShellScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

export function handleShellProtocol(rendererDir: string): void {
  const root = normalize(rendererDir)
  protocol.handle('app', async (req) => {
    const url = new URL(req.url)
    if (url.host !== 'shell') return new Response('Not found', { status: 404 })
    const file = normalize(join(root, decodeURIComponent(url.pathname)))
    if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 })
    try {
      // fs reads inside app.asar; file:// would need the privileged-file-protocol fuse.
      const body = await readFile(file)
      return new Response(body, { headers: { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' } })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
