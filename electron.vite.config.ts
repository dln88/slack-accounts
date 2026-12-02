import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {
    build: {
      // Both preloads run in sandboxed renderers, so each must be one self-contained CommonJS file.
      isolatedEntries: true,
      externalizeDeps: false,
      rolldownOptions: {
        input: {
          shell: resolve(__dirname, 'src/preload/shell.ts'),
          slack: resolve(__dirname, 'src/preload/slack.ts')
        }
      }
    }
  },
  renderer: {
    plugins: [react()]
  }
})
