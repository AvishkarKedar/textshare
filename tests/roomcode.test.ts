import { describe, it, expect } from 'vitest'
import {
  CODE_ALPHABET,
  CODE_MAX,
  CODE_MIN,
  isValidCustomCode,
  randomRoomCode,
  sanitizeCustomCode,
} from '../src/lib/roomcode'

describe('room codes — sanitize', () => {
  it('uppercases and keeps alphanumerics only', () => {
    expect(sanitizeCustomCode('study-24')).toBe('STUDY24')
    expect(sanitizeCustomCode('ab cd')).toBe('ABCD')
    expect(sanitizeCustomCode('hello_world!')).toBe('HELLOWORLD')
  })

  it('is safe for any junk input (never throws, never injects path metachars)', () => {
    expect(sanitizeCustomCode('')).toBe('')
    expect(sanitizeCustomCode('../etc/passwd')).toBe('ETCPASSWD')
    expect(sanitizeCustomCode('a b/c:d?e#f')).toBe('ABCDEF')
    expect(sanitizeCustomCode('room<script>')).toBe('ROOMSCRIPT')
  })

  it('caps length at the relay limit of 12', () => {
    expect(CODE_MAX).toBe(12)
    expect(sanitizeCustomCode('ABCDEFGHIJKLMNOP')).toHaveLength(CODE_MAX)
    expect(sanitizeCustomCode('ABCDEFGHIJKLMNOP')).toBe('ABCDEFGHIJKL')
  })
})

describe('room codes — validation (relay parity)', () => {
  it('accepts 4–12 alphanumeric codes, including ambiguous chars', () => {
    expect(isValidCustomCode('TEAM')).toBe(true) // minimum length
    expect(isValidCustomCode('ALGOREVIEW')).toBe(true) // 10 chars
    expect(isValidCustomCode('SPRINT2026')).toBe(true) // 10 chars
    expect(isValidCustomCode('OIL0IL0IL0IL')).toBe(true) // 12 chars, ambiguous chars allowed
  })

  it('rejects too short, too long, empty, and non-alphanumeric codes', () => {
    expect(isValidCustomCode('')).toBe(false)
    expect(isValidCustomCode('ABC')).toBe(false)
    expect(isValidCustomCode('ABCDEFGHIJKLM')).toBe(false) // 13 chars
    expect(isValidCustomCode('TEAM 24')).toBe(false) // space
    expect(isValidCustomCode('TEАM')).toBe(false) // cyrillic А is not A–Z
  })

  it('sanitize + validate compose into a single normalizer', () => {
    // a messy but valid intent becomes a relay-acceptable code
    const code = sanitizeCustomCode(' algo review-26 ')
    expect(code).toBe('ALGOREVIEW26')
    expect(isValidCustomCode(code)).toBe(true)
  })
})

describe('room codes — random generator', () => {
  it('produces 6-char codes from the unambiguous alphabet only', () => {
    for (let i = 0; i < 200; i++) {
      const c = randomRoomCode()
      expect(c).toHaveLength(6)
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch)
      // none of the ambiguous characters the random alphabet excludes
      expect(c).not.toMatch(/[ILO01]/)
    }
  })

  it('honours custom lengths within relay bounds', () => {
    expect(randomRoomCode(4)).toHaveLength(4)
    expect(randomRoomCode(12)).toHaveLength(12)
  })

  it('is actually random (distinct across 500 draws)', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 500; i++) seen.add(randomRoomCode())
    expect(seen.size).toBeGreaterThan(490)
  })
})
