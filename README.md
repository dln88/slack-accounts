# Slack Accounts

A small macOS app that wraps the Slack web client so you can stay signed in to **several accounts in the same workspace**, across any number of workspaces, in one window. Its main goal is making it hard to send from the wrong account.

This is an independent project. It isn't made, endorsed or supported by Slack. It loads Slack's own web client and uses no Slack API.

```
[Workspace rail] [Account rail] [ banner: account · workspace ]
                                [ Slack (real web client)     ]
```

- Every account runs in its own isolated browser session, the same as having one browser profile per account. The app never sees or stores your password; you sign in on Slack's own page.
- Every account has a color. The banner, the frame around Slack, the rail tile and the outline of the message box all use it.
- **Send guard** (set per account):
  - **After switching** (default): the first message you send within 2 minutes of switching to that account needs confirming.
  - **Always**: every message needs confirming. Good for accounts you use rarely.
  - **Off**: never asks.

  The confirmation panel shows the account in its color. Press **⌘↩** (or click) to send and **Esc** to cancel. A plain Enter does nothing there, so pressing Enter twice by reflex can't get past it.
- Notifications are prefixed with the account label, e.g. `[Alt] #general`. Clicking one switches to that account.

## Setup

```bash
npm install
```

npm on this machine sometimes skips Electron's download step. If `npm run dev` says "Electron uninstall", run `node node_modules/electron/install.js`. The `postinstall` script does this too.

## Run in development

```bash
npm run dev
```

Development uses its own profile (`~/Library/Application Support/Slack Accounts (dev)`), so test sign-ins never mix with the installed app.

## Build and install

```bash
npm run dist
```

This produces `dist/Slack Accounts-<version>-arm64.dmg` for Apple Silicon Macs running macOS 13 or later. The app is ad-hoc signed, not notarized, so macOS blocks it the first time it opens:

1. Drag the app to Applications and open it. macOS says it can't verify the app. Click **Done**.
2. Open **System Settings → Privacy & Security**, scroll down to the message about Slack Accounts, and click **Open Anyway**. Confirm with your password.

On macOS 15 and later, right-click → Open no longer skips this check. Macs managed by a company may not offer **Open Anyway** at all. There are no automatic updates: to update, replace the app in Applications. Accounts and sign-ins are kept, because they live in `~/Library/Application Support/Slack Accounts`, not inside the app.

Hardening in the packaged app:
- Electron fuses: RunAsNode off, NODE_OPTIONS and `--inspect` off, app code loads only from the integrity-checked `app.asar`, and cookies are encrypted at rest using the macOS Keychain.
- The shell UI is served from a private `app://` scheme instead of `file://`.
- Every Slack view is sandboxed with context isolation.

Check the fuses with:

```bash
npx @electron/fuses read --app "dist/mac-arm64/Slack Accounts.app"
```

## Using it

1. Click **+** on the workspace rail. Enter a name and the Slack URL (`acme` or `acme.slack.com`).
2. Add an account: give it a label and color, and pick a send-guard mode. Sign in on the Slack page that opens. If Google sign-in refuses embedded browsers, use the email code option.
3. Add more accounts to the same workspace the same way. Each one has its own sign-in.
4. Right-click a tile to edit, reload, suspend (frees memory, stops notifications) or remove it. Removing an account deletes its local session data.
5. Drag tiles to reorder them.

If you changed Slack's preference so that **⌘ Enter** sends a message, select the same option in **Settings (⌘,)**. The guard then intercepts ⌘↩, and the panel confirms with ⇧⌘↩ instead.

### Shortcuts

| Keys | Action |
| --- | --- |
| ⌃⌘1…9 | Switch workspace |
| ⌃⌥1…9 | Switch account in the current workspace |
| ⌘, | Settings |
| ⌘R | Reload the current account |
| ⌘[ / ⌘] | Back / forward |
| ⌘0 / ⌘+ / ⌘− | Zoom |

Closing the window hides it, so notifications keep arriving. Quit with ⌘Q.

## How it works

| Path | Role |
| --- | --- |
| `src/main/views.ts` | One `WebContentsView` per account, each with `persist:acct-<id>` partition. All non-suspended accounts load at startup, one after another |
| `src/main/session.ts` | Per-partition setup: user agent, permissions, downloads, navigation rules |
| `src/preload/slack.ts` | Runs inside each Slack page: send guard, confirmation panel, notification labels, unread detection |
| `src/shared/guard.ts` | Pure send-guard decision logic (unit tested) |
| `src/shared/configOps.ts` | Workspace/account model and its operations (unit tested) |
| `src/renderer/` | The shell UI: rails, banner, dialogs (React) |

Config lives in `~/Library/Application Support/Slack Accounts/config.json`. It holds labels, colors, URLs and order, and no credentials.

Navigation rules:
- While an account is signing in (before the Slack client has opened), any `https` page loads inside the app. Sign-in providers pass through several of their own domains on the way back to Slack. Google, for example, sets cookies on a regional `google.com` address after you approve a sign-in.
- Once Slack is open, Slack hosts and the sign-in providers listed in Settings stay inside the app. Every other link opens in your default browser.
- `slack://` "open in app" redirects are blocked.
- Anything blocked or sent to the browser is logged as `[navigation] …` in the app's output.

## Limits

- **Slack's page structure is not a stable API.** The send guard finds the message box with selectors and fallbacks. If a Slack update breaks this, the banner shows **"⚠ Guard: message box not found"**; it never fails silently. Unread badges and the scraped workspace icons and avatars are best effort for the same reason.
- The guard has been tested in a signed-in Slack client:
  - Enter opens the panel and Esc cancels.
  - Every confirmation sent exactly one message.
  - Shift+Enter adds a line.
  - Enter in the @-mention list picks a name instead of opening the panel.

  Clicking Slack's Send button hasn't been confirmed in a real client yet. The guard recognizes Slack's autocomplete menu by `data-qa="texty_autocomplete_menu"`. If it can't find that, it falls back to any list box that ends just above the message box.
- **Google sign-in:** passkeys and security keys don't work inside Electron, so Google can count those attempts as failures and show "Too many failed attempts". On Google's 2-Step Verification screen, choose **Try another way** and pick the phone prompt or a code (SMS or authenticator app). If a sign-in gets stuck, right-click the account tile and choose **Reload** to start over at the workspace's Slack page.
- Every account that isn't suspended loads at startup (one after another), so all of them get notifications and badges. Each uses roughly 300–500 MB. Suspend accounts you aren't using.
- This app does not hide or disguise anything. Every account uses the same standard Chrome user agent (needed because Slack rejects Electron's), and to Slack and your workspace admins each account looks like a normal browser sign-in.

## Tests

```bash
npm run typecheck
npm test
```
