// electron-builder afterPack hook: harden the Electron binary with fuses, then ad-hoc sign.
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)

  await flipFuses(appPath, {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: false,
    resetAdHocDarwinSignature: true,
    [FuseV1Options.RunAsNode]: false, // ELECTRON_RUN_AS_NODE can't turn the app into a plain node binary
    [FuseV1Options.EnableCookieEncryption]: true, // Slack session cookies encrypted at rest (Keychain)
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false
  })

  // Ad-hoc signature so Apple Silicon will run it. Not notarized: first launch needs right-click → Open.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' })
}
