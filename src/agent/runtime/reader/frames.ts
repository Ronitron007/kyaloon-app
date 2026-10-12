import type { FrameClass } from '../../agent-contracts'
import { LABEL_UNITS, pageString } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { coverage, viewport } from './layout'

export type FramePart = { origin: string; class: FrameClass; covers: number }

const LOGIN_HOSTS = ['accounts.google.com', 'appleid.apple.com']
const CHALLENGE_HOSTS = ['challenges.cloudflare.com', 'awswaf.com']
const HTTP_URL = /^https?:\/\//i

export function classifyFrame(origin: string, paymentHosts: readonly string[]): FrameClass {
  const host = URL.canParse(origin) ? new URL(origin).hostname : ''
  if (matchesHost(host, paymentHosts)) return 'payment'
  if (matchesHost(host, LOGIN_HOSTS)) return 'login'
  if (matchesHost(host, CHALLENGE_HOSTS)) return 'challenge'
  return 'other'
}

export function matchesHost(host: string, suffixes: readonly string[]): boolean {
  const name = host.toLowerCase()
  return name !== '' && suffixes.some((suffix) => name === suffix || name.endsWith(`.${suffix}`))
}

export function readFrames(paymentHosts: readonly string[]): FramePart[] {
  const vp = viewport()
  const frames: FramePart[] = []
  for (const frame of Array.from(document.querySelectorAll('iframe, frame'))) {
    const origin = crossOrigin(frame)
    if (origin === undefined || !isElementVisible(frame)) continue
    frames.push({ origin: pageString(origin, LABEL_UNITS), class: classifyFrame(origin, paymentHosts), covers: coverage(frame.getBoundingClientRect(), vp) })
  }
  return frames.sort((a, b) => Number(a.class === 'other') - Number(b.class === 'other') || b.covers - a.covers)
}

function crossOrigin(frame: Element): string | undefined {
  const src = frame instanceof HTMLIFrameElement || frame instanceof HTMLFrameElement ? frame.src : ''
  if (!HTTP_URL.test(src) || !URL.canParse(src)) return undefined
  const { origin } = new URL(src)
  return origin === location.origin ? undefined : origin
}
