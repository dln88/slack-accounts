import { describe, expect, it } from 'vitest'
import { isConfirmKeystroke, isGuardArmed, isSendKeystroke, shouldIntercept, type InterceptInput, type KeySnapshot } from './guard'

const key = (over: Partial<KeySnapshot> = {}): KeySnapshot => ({
  key: 'Enter',
  keyCode: 13,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  isComposing: false,
  ...over
})

const NOW = 1_000_000
const base = (over: Partial<InterceptInput> = {}): InterceptInput => ({
  key: key(),
  composer: { isComposer: true, isEmpty: false, popupOpen: false },
  guard: { mode: 'always', lastSwitchAt: NOW - 10_000, confirmedForSwitchAt: null, afterSwitchWindowMs: 120_000 },
  sendKey: 'enter',
  now: NOW,
  bypass: false,
  ...over
})

describe('isSendKeystroke', () => {
  it('plain Enter sends with the default preference', () => {
    expect(isSendKeystroke(key(), 'enter')).toBe(true)
  })
  it('Shift+Enter is a newline', () => {
    expect(isSendKeystroke(key({ shiftKey: true }), 'enter')).toBe(false)
  })
  it('IME composition never sends (Vietnamese Telex, CJK)', () => {
    expect(isSendKeystroke(key({ isComposing: true }), 'enter')).toBe(false)
    expect(isSendKeystroke(key({ keyCode: 229 }), 'enter')).toBe(false)
  })
  it('with the Cmd+Enter preference only Cmd/Ctrl+Enter sends', () => {
    expect(isSendKeystroke(key(), 'modEnter')).toBe(false)
    expect(isSendKeystroke(key({ metaKey: true }), 'modEnter')).toBe(true)
    expect(isSendKeystroke(key({ ctrlKey: true }), 'modEnter')).toBe(true)
  })
  it('other keys never send', () => {
    expect(isSendKeystroke(key({ key: 'a' }), 'enter')).toBe(false)
  })
})

describe('isGuardArmed', () => {
  const g = { lastSwitchAt: NOW - 10_000, confirmedForSwitchAt: null, afterSwitchWindowMs: 120_000 }
  it('off never arms, always always arms', () => {
    expect(isGuardArmed({ ...g, mode: 'off' }, NOW)).toBe(false)
    expect(isGuardArmed({ ...g, mode: 'always', confirmedForSwitchAt: g.lastSwitchAt }, NOW)).toBe(true)
  })
  it('afterSwitch arms within the window after a switch', () => {
    expect(isGuardArmed({ ...g, mode: 'afterSwitch' }, NOW)).toBe(true)
  })
  it('afterSwitch disarms once the window passes', () => {
    expect(isGuardArmed({ ...g, mode: 'afterSwitch' }, NOW + 200_000)).toBe(false)
  })
  it('afterSwitch disarms after one confirmed send, and re-arms on the next switch', () => {
    expect(isGuardArmed({ ...g, mode: 'afterSwitch', confirmedForSwitchAt: g.lastSwitchAt }, NOW)).toBe(false)
    expect(isGuardArmed({ ...g, mode: 'afterSwitch', confirmedForSwitchAt: g.lastSwitchAt, lastSwitchAt: NOW }, NOW)).toBe(true)
  })
})

describe('shouldIntercept', () => {
  it('holds a send from the message box when armed', () => {
    expect(shouldIntercept(base())).toBe(true)
  })
  it('lets the confirmed keystroke through', () => {
    expect(shouldIntercept(base({ bypass: true }))).toBe(false)
  })
  it('ignores Enter outside the message box (search, quick switcher)', () => {
    expect(shouldIntercept(base({ composer: { isComposer: false, isEmpty: false, popupOpen: false } }))).toBe(false)
  })
  it('ignores Enter in an empty message box', () => {
    expect(shouldIntercept(base({ composer: { isComposer: true, isEmpty: true, popupOpen: false } }))).toBe(false)
  })
  it('lets Enter pick an @-mention from the autocomplete list', () => {
    expect(shouldIntercept(base({ composer: { isComposer: true, isEmpty: false, popupOpen: true } }))).toBe(false)
  })
  it('does nothing when the guard is off', () => {
    expect(shouldIntercept(base({ guard: { ...base().guard, mode: 'off' } }))).toBe(false)
  })
  it('does not treat Shift+Enter as a send', () => {
    expect(shouldIntercept(base({ key: key({ shiftKey: true }) }))).toBe(false)
  })
})

describe('isConfirmKeystroke', () => {
  it('needs a modifier, so a reflex second Enter cannot confirm', () => {
    expect(isConfirmKeystroke(key(), 'enter')).toBe(false)
    expect(isConfirmKeystroke(key({ metaKey: true }), 'enter')).toBe(true)
  })
  it('differs from the send key when Cmd+Enter sends', () => {
    expect(isConfirmKeystroke(key({ metaKey: true }), 'modEnter')).toBe(false)
    expect(isConfirmKeystroke(key({ metaKey: true, shiftKey: true }), 'modEnter')).toBe(true)
  })
})
