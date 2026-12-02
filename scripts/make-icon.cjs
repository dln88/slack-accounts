// Renders build/icon.png (1024x1024) with Electron. Run: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const path = require('node:path')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2f36"/><stop offset="1" stop-color="#121316"/></linearGradient></defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#bg)"/>
  <circle cx="392" cy="420" r="150" fill="#30A46C"/>
  <circle cx="632" cy="420" r="150" fill="#E5484D" opacity=".92"/>
  <circle cx="512" cy="628" r="150" fill="#0090FF" opacity=".9"/>
  <circle cx="512" cy="489" r="58" fill="#fff"/>
</svg>`

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`))
  await new Promise((r) => setTimeout(r, 300))
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 })
  const out = path.join(__dirname, '..', 'build', 'icon.png')
  writeFileSync(out, img.resize({ width: 1024, height: 1024 }).toPNG())
  console.log('wrote', out)
  app.quit()
})
