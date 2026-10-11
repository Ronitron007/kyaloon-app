import { describe, expect, it } from 'vitest'
import { FramePart } from '../bridge'
import { FRAME_CLASS_ORDER, classifyFrame, frameParts, type PageFrame } from './frames'

describe('classifyFrame', () => {
  it('takes a payment host and its subdomains from the list that Swift sends', () => {
    expect(classifyFrame('https://api.razorpay.com', ['razorpay.com'])).toBe('payment')
    expect(classifyFrame('https://razorpay.com', ['razorpay.com'])).toBe('payment')
    expect(classifyFrame('https://api.razorpay.com', [])).toBe('other')
    expect(classifyFrame('https://notrazorpay.com', ['razorpay.com'])).toBe('other')
  })

  it('takes Google and Apple sign-in hosts as login', () => {
    expect(classifyFrame('https://accounts.google.com', [])).toBe('login')
    expect(classifyFrame('https://appleid.apple.com', [])).toBe('login')
    expect(classifyFrame('https://idmsa.apple.com', [])).toBe('login')
  })

  it('takes Cloudflare challenge and AWS WAF hosts as challenge', () => {
    expect(classifyFrame('https://challenges.cloudflare.com', [])).toBe('challenge')
    expect(classifyFrame('https://abc123.us-east-1.captcha.awswaf.com', [])).toBe('challenge')
    expect(classifyFrame('https://token.awswaf.com', [])).toBe('challenge')
  })

  it('gives other to any other origin and to a bad origin', () => {
    expect(classifyFrame('https://www.youtube.com', [])).toBe('other')
    expect(classifyFrame('not an origin', [])).toBe('other')
  })

  it('lets a payment host win over a fixed list', () => {
    expect(classifyFrame('https://accounts.google.com', ['accounts.google.com'])).toBe('payment')
  })
})

describe('frameParts', () => {
  const frame = (host: string, covers = 0): PageFrame => ({ origin: `https://${host}`, covers })

  it('keeps 10 frames and never drops a payment or a challenge frame', () => {
    const others = Array.from({ length: 11 }, (_, index) => frame(`other${index}.example.com`))
    const parts = frameParts([...others, frame('challenges.cloudflare.com', 5), frame('api.razorpay.com', 60)], ['razorpay.com'])
    expect(parts).toHaveLength(10)
    expect(parts.slice(0, 2)).toEqual([
      { origin: 'https://api.razorpay.com', class: 'payment', covers: 60 },
      { origin: 'https://challenges.cloudflare.com', class: 'challenge', covers: 5 },
    ])
    expect(parts.slice(2).map((part) => part.origin)).toEqual(others.slice(0, 8).map((entry) => entry.origin))
  })

  it('gives no frame for no frame', () => {
    expect(frameParts([], [])).toEqual([])
  })
})

describe('FRAME_CLASS_ORDER', () => {
  it('lists every frame class of the contract once, so a new class cannot be dropped', () => {
    expect([...FRAME_CLASS_ORDER].sort()).toEqual([...FramePart.shape.class.options].sort())
    expect(new Set(FRAME_CLASS_ORDER).size).toBe(FRAME_CLASS_ORDER.length)
  })
})
