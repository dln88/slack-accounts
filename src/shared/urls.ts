/** Hosts the Slack web client itself is served from. Links here stay inside the account view. */
export const SLACK_HOST_SUFFIXES = ['slack.com', 'slack-edge.com', 'slack-files.com', 'slack-imgs.com', 'slackb.com']

export const DEFAULT_SSO_HOSTS = [
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'okta.com',
  'onelogin.com',
  'appleid.apple.com'
]

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith('.' + suffix)
}

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

export function isSlackUrl(url: string): boolean {
  const u = parse(url)
  if (!u || u.protocol !== 'https:') return false
  const host = u.hostname.toLowerCase()
  return SLACK_HOST_SUFFIXES.some((s) => hostMatches(host, s))
}

/**
 * Pop-ups Slack opens to hand off from sign-in to the client ("Launching <workspace>…" or the
 * client itself). These belong in the account view, not a separate window.
 */
export function isClientHandoffUrl(url: string): boolean {
  if (!isSlackUrl(url)) return false
  const u = new URL(url)
  return u.pathname.startsWith('/ssb/redirect') || (u.hostname === 'app.slack.com' && u.pathname.startsWith('/client'))
}

/** URLs allowed to load inside an account view: Slack itself plus configured sign-in providers. */
export function isInAppUrl(url: string, ssoHosts: string[]): boolean {
  if (isSlackUrl(url)) return true
  const u = parse(url)
  if (!u || u.protocol !== 'https:') return false
  const host = u.hostname.toLowerCase()
  return ssoHosts.some((s) => hostMatches(host, s.trim().toLowerCase()))
}

/** The Slack client itself (as opposed to sign-in, landing or redirect pages). */
export function isSlackClientUrl(url: string): boolean {
  if (!isSlackUrl(url)) return false
  const u = new URL(url)
  return (u.hostname === 'app.slack.com' && u.pathname.startsWith('/client')) || /^\/(messages|archives)(\/|$)/.test(u.pathname)
}

export type NavigationDecision = 'allow' | 'external' | 'block'

/**
 * What to do when an account view's main frame is about to go from `currentUrl` to `targetUrl`.
 * Before the Slack client has loaded, the view is in a sign-in flow, and identity providers hop
 * across many https domains (Google sets cookies on www.google.<country> and accounts.youtube.com,
 * sends people to 2-Step Verification setup, company SSO lives on its own domains), so any https
 * page is allowed. Once in the Slack client, only Slack and sign-in providers stay in the app.
 */
export function navigationDecision(currentUrl: string, targetUrl: string, ssoHosts: string[]): NavigationDecision {
  if (isInAppUrl(targetUrl, ssoHosts)) return 'allow'
  const target = parse(targetUrl)
  if (!target) return 'block'
  if (target.protocol !== 'https:') return isSafeExternalUrl(targetUrl) ? 'external' : 'block'
  return isSlackClientUrl(currentUrl) ? 'external' : 'allow'
}

/** Only these schemes may be handed to the OS to open. */
export function isSafeExternalUrl(url: string): boolean {
  const u = parse(url)
  return !!u && (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:')
}

/**
 * Turn what the user typed ("acme", "acme.slack.com", "https://acme.slack.com/x") into
 * a workspace sign-in URL like https://acme.slack.com/. Returns null if it isn't a Slack workspace.
 */
export function normalizeWorkspaceUrl(input: string): string | null {
  let s = input.trim()
  if (!s) return null
  if (/^[a-z0-9][a-z0-9-]*$/i.test(s)) s = `${s}.slack.com`
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`
  const u = parse(s)
  if (!u) return null
  const host = u.hostname.toLowerCase()
  if (!hostMatches(host, 'slack.com')) return null
  if (host === 'slack.com' || host === 'www.slack.com') return null
  return `https://${host}/`
}
