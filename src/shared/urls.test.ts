import { describe, expect, it } from 'vitest'
import { DEFAULT_SSO_HOSTS, isClientHandoffUrl, isInAppUrl, isSafeExternalUrl, isSlackUrl, navigationDecision, normalizeWorkspaceUrl } from './urls'

describe('normalizeWorkspaceUrl', () => {
  it.each([
    ['acme', 'https://acme.slack.com/'],
    ['acme.slack.com', 'https://acme.slack.com/'],
    ['https://Acme.slack.com/messages/C123', 'https://acme.slack.com/'],
    ['acme.enterprise.slack.com', 'https://acme.enterprise.slack.com/']
  ])('%s -> %s', (input, out) => expect(normalizeWorkspaceUrl(input)).toBe(out))

  it.each(['', 'example.com', 'slack.com', 'https://evil.com/?x=.slack.com', 'acme.slack.com.evil.com'])('rejects %j', (input) =>
    expect(normalizeWorkspaceUrl(input)).toBeNull()
  )
})

describe('navigation rules', () => {
  it('keeps Slack hosts in the app', () => {
    expect(isSlackUrl('https://app.slack.com/client/T1/C1')).toBe(true)
    expect(isSlackUrl('https://a.slack-edge.com/x.js')).toBe(true)
  })
  it('does not trust look-alike hosts or plain http', () => {
    expect(isSlackUrl('https://notslack.com')).toBe(false)
    expect(isSlackUrl('https://slack.com.evil.com')).toBe(false)
    expect(isSlackUrl('http://app.slack.com')).toBe(false)
  })
  it('allows configured sign-in providers inside the app', () => {
    expect(isInAppUrl('https://accounts.google.com/o/oauth2', DEFAULT_SSO_HOSTS)).toBe(true)
    expect(isInAppUrl('https://acme.okta.com/login', DEFAULT_SSO_HOSTS)).toBe(true)
    expect(isInAppUrl('https://docs.google.com/doc', DEFAULT_SSO_HOSTS)).toBe(false)
  })
  it('only hands http(s) and mailto links to the OS', () => {
    expect(isSafeExternalUrl('https://example.com')).toBe(true)
    expect(isSafeExternalUrl('mailto:a@b.c')).toBe(true)
    expect(isSafeExternalUrl('slack://open')).toBe(false)
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false)
  })
})

describe('isClientHandoffUrl', () => {
  it('catches the sign-in hand-off pages Slack opens as pop-ups', () => {
    expect(isClientHandoffUrl('https://acme.slack.com/ssb/redirect?entry_point=signin')).toBe(true)
    expect(isClientHandoffUrl('https://app.slack.com/client/T123/C456')).toBe(true)
  })
  it('leaves other Slack pop-ups and other sites alone', () => {
    expect(isClientHandoffUrl('https://files.slack.com/files-pri/T1-F1/x.pdf')).toBe(false)
    expect(isClientHandoffUrl('https://app.slack.com/huddle/T1/C1')).toBe(false)
    expect(isClientHandoffUrl('https://evil.com/ssb/redirect')).toBe(false)
  })
})

describe('navigationDecision', () => {
  const SIGNIN = 'https://accounts.google.com/v3/signin/challenge/dp'
  const CLIENT = 'https://app.slack.com/client/T1/C1'
  it('lets sign-in flows hop across Google and other identity-provider domains', () => {
    expect(navigationDecision(SIGNIN, 'https://www.google.com.vn/accounts/SetSID?x=1', DEFAULT_SSO_HOSTS)).toBe('allow')
    expect(navigationDecision(SIGNIN, 'https://gds.google.com/web/chip', DEFAULT_SSO_HOSTS)).toBe('allow')
    expect(navigationDecision('https://acme.slack.com/', 'https://sso.acme-corp.example/login', DEFAULT_SSO_HOSTS)).toBe('allow')
    expect(navigationDecision('', 'https://acme.slack.com/', DEFAULT_SSO_HOSTS)).toBe('allow')
  })
  it('sends other sites to the browser once in the Slack client', () => {
    expect(navigationDecision(CLIENT, 'https://docs.google.com/document/d/1', DEFAULT_SSO_HOSTS)).toBe('external')
    expect(navigationDecision(CLIENT, 'https://app.slack.com/client/T1/C2', DEFAULT_SSO_HOSTS)).toBe('allow')
  })
  it('never loads plain http or odd schemes in the app', () => {
    expect(navigationDecision(SIGNIN, 'http://example.com/', DEFAULT_SSO_HOSTS)).toBe('external')
    expect(navigationDecision(SIGNIN, 'slack://open', DEFAULT_SSO_HOSTS)).toBe('block')
    expect(navigationDecision(SIGNIN, 'file:///etc/passwd', DEFAULT_SSO_HOSTS)).toBe('block')
  })
})
