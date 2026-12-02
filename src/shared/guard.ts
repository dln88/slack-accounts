import type { GuardMode, SendKey } from './types'

/** Confirm keys pressed sooner than this after the panel opens are ignored (stops reflex double-presses). */
export const CONFIRM_ARM_DELAY_MS = 400

/** How long a confirmed send may take to arrive back as a trusted keystroke. */
export const BYPASS_TTL_MS = 1500

export interface KeySnapshot {
  key: string
  keyCode?: number
  shiftKey: boolean
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  isComposing: boolean
}

export interface ComposerSnapshot {
  /** Focus is in a Slack message box (not search, not the quick switcher). */
  isComposer: boolean
  /** Message box has no text and no attachments. */
  isEmpty: boolean
  /** An autocomplete list (@-mention, #channel, :emoji:) is open, so Enter picks an item. */
  popupOpen: boolean
}

export interface GuardState {
  mode: GuardMode
  lastSwitchAt: number
  /** The `lastSwitchAt` value for which a send was already confirmed, if any. */
  confirmedForSwitchAt: number | null
  afterSwitchWindowMs: number
}

/** True for a keystroke that would make Slack send the message, given the user's send-key preference. */
export function isSendKeystroke(k: KeySnapshot, sendKey: SendKey): boolean {
  if (k.key !== 'Enter') return false
  // IME composition (e.g. Vietnamese Telex, CJK): Enter commits text, it does not send.
  if (k.isComposing || k.keyCode === 229) return false
  if (sendKey === 'enter') return !k.shiftKey && !k.altKey && !k.ctrlKey && !k.metaKey
  return (k.metaKey || k.ctrlKey) && !k.shiftKey && !k.altKey
}

/** True when sends from this account currently need confirmation. */
export function isGuardArmed(g: GuardState, now: number): boolean {
  switch (g.mode) {
    case 'off':
      return false
    case 'always':
      return true
    case 'afterSwitch':
      if (g.confirmedForSwitchAt === g.lastSwitchAt) return false
      return now - g.lastSwitchAt <= g.afterSwitchWindowMs
  }
}

export interface InterceptInput {
  key: KeySnapshot
  composer: ComposerSnapshot
  guard: GuardState
  sendKey: SendKey
  now: number
  /** A confirmed send is in flight and this keystroke is it. */
  bypass: boolean
}

/** Decide whether a keydown in a Slack page must be held for confirmation. */
export function shouldIntercept(i: InterceptInput): boolean {
  if (i.bypass) return false
  if (!isSendKeystroke(i.key, i.sendKey)) return false
  if (!i.composer.isComposer || i.composer.isEmpty || i.composer.popupOpen) return false
  return isGuardArmed(i.guard, i.now)
}

/** Keys that confirm the panel. Differs from the send key so a reflex double-press cannot confirm. */
export function isConfirmKeystroke(k: KeySnapshot, sendKey: SendKey): boolean {
  if (k.key !== 'Enter' || k.isComposing) return false
  const mod = k.metaKey || k.ctrlKey
  if (sendKey === 'enter') return mod && !k.shiftKey && !k.altKey
  return mod && k.shiftKey && !k.altKey
}

export function confirmKeyLabel(sendKey: SendKey): string {
  return sendKey === 'enter' ? '⌘↩' : '⇧⌘↩'
}
