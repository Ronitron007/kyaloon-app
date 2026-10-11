import type { FrameClass } from '../../agent-contracts'
import type { FramePart } from '../bridge'
import { pageString, LABEL_UNITS } from '../text'
import { isElementVisible } from '../vendor/playwright/injected/domUtils'
import { boxOf, coverage, visiblePart, type Viewport } from './layout'

const MAX_FRAMES = 10
const MIN_FRAME_SIDE = 10

// Fixed lists. Swift sends the payment hosts (SitePolicy), so this file holds no payment host.
const LOGIN_HOSTS: readonly string[] = ['accounts.google.com', 'appleid.apple.com', 'idmsa.apple.com']
const CHALLENGE_HOSTS: readonly string[] = ['challenges.cloudflare.com', 'awswaf.com']
export const FRAME_CLASS_ORDER = ['payment', 'challenge', 'login', 'other'] as const satisfies readonly FrameClass[]

// A class of the contract that the list lacks makes the next line a type error, so a new class cannot be dropped.
type Assert<T extends true> = T
type EveryClassListed = Assert<[Exclude<FrameClass, (typeof FRAME_CLASS_ORDER)[number]>] extends [never] ? true : false>

/** The host is a listed domain or a subdomain of one. */
function onDomain(host: string, listed: readonly string[]): boolean {
  return listed.some((entry) => host === entry || host.endsWith(`.${entry}`))
}

/** The class of a frame by its origin. A payment host wins over the fixed lists. */
export function classifyFrame(origin: string, paymentHosts: readonly string[]): FrameClass {
  let host: string
  try {
    host = new URL(origin).hostname.toLowerCase()
  } catch {
    return 'other'
  }
  if (onDomain(host, paymentHosts)) return 'payment'
  if (onDomain(host, CHALLENGE_HOSTS)) return 'challenge'
  if (onDomain(host, LOGIN_HOSTS)) return 'login'
  return 'other'
}

export interface PageFrame {
  origin: string
  covers: number
}

function frameOrigin(frame: HTMLIFrameElement): string | undefined {
  try {
    const url = new URL(frame.src)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== location.origin ? url.origin : undefined
  } catch {
    return undefined
  }
}

/** The cross-origin frames that the page shows, in document order. A hidden frame and a tracking pixel are left out. */
export function readPageFrames(body: Element, viewport: Viewport): PageFrame[] {
  const frames: PageFrame[] = []
  for (const frame of body.querySelectorAll('iframe')) {
    const origin = frameOrigin(frame)
    const box = origin === undefined ? undefined : boxOf(frame)
    if (origin === undefined || box === undefined || !isElementVisible(frame)) continue
    if (box.right - box.left < MIN_FRAME_SIDE || box.bottom - box.top < MIN_FRAME_SIDE) continue
    const part = visiblePart(box, viewport)
    frames.push({ origin, covers: part === undefined ? 0 : coverage(part, viewport) })
  }
  return frames
}

/** At most 10 frames. Payment and challenge frames come first, so the cut never drops one. */
export function frameParts(frames: readonly PageFrame[], paymentHosts: readonly string[]): FramePart[] {
  const classed = frames.map((frame) => ({ frame, class: classifyFrame(frame.origin, paymentHosts) }))
  return FRAME_CLASS_ORDER.flatMap((frameClass) => classed.filter((entry) => entry.class === frameClass))
    .slice(0, MAX_FRAMES)
    .map(({ frame, class: frameClass }) => ({ origin: pageString(frame.origin, LABEL_UNITS), class: frameClass, covers: frame.covers }))
}
