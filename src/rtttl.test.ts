import { describe, expect, it } from 'vitest'
import { FREQUENCIES, insertNote, parse, removeNote, replaceNote, serialize, tidy, timeline, withSettings } from './rtttl'

const CHOCOBO = 'chocobo:d=8,o=5,b=160:4d6,b,g,e,d6,b,g,16b,8p.,g,p,4b.'
const errors = (t: string) => parse(t).issues.filter((i) => i.level === 'error')
const warnings = (t: string) => parse(t).issues.filter((i) => i.level === 'warning')

describe('parse', () => {
  it('reads a real tone with no complaints, and writes the same music back', () => {
    const p = parse(CHOCOBO)
    expect(p).toMatchObject({ name: 'chocobo', den: 8, octave: 5, bpm: 160, playable: true, issues: [] })
    expect(p.notes).toHaveLength(12)
    expect(p.notes[0]).toMatchObject({ den: 4, pitch: 26, dot: false })
    expect(p.notes[8]).toMatchObject({ den: 8, pitch: null, dot: true })
    expect(serialize(p)).toBe('chocobo:d=8,o=5,b=160:4d6,b,g,e,d6,b,g,16b,p.,g,p,4b.')
  })
  it('points each note at its source text', () => {
    const text = 'x:d=4,o=5,b=100: c , 8d#6.\n,p'
    expect(parse(text).notes.map((n) => text.slice(n.start, n.end))).toEqual(['c', '8d#6.', 'p'])
  })
  it('falls back to defaults for missing settings', () => {
    const p = parse('x::c')
    expect(p).toMatchObject({ den: 4, octave: 6, bpm: 63, playable: true })
    expect(warnings('x::c')).toHaveLength(1)
  })
  it.each([
    'c,d,e', 'x:c,d', 'x:d=3,o=5,b=100:c', 'x:d=4,o=3,b=100:c', 'x:d=4,o=8,b=100:c', 'x:d=4,o=5,b=3:c',
    `${'n'.repeat(64)}:d=4,o=5,b=100:c`,
  ])('refuses a broken header: %s', (t) => {
    expect(errors(t)).toHaveLength(1)
    expect(timeline(parse(t))).toEqual([])
  })
  it('accepts a 63-character name', () => {
    expect(errors(`${'n'.repeat(63)}:d=4,o=5,b=100:c`)).toEqual([])
  })
  it('treats h as b, and a sharp as one semitone up from any letter', () => {
    expect(parse('x:d=4,o=5,b=100:h,b,e#,f,b#,c6').notes.map((n) => n.pitch)).toEqual([23, 23, 17, 17, 24, 24])
  })
  it.each(['x', '8', 'c3', 'c8', 'b#7', 'cc', '0c', '256c'])('rejects %s', (n) => {
    expect(errors(`x:d=4,o=5,b=100:${n}`)).toHaveLength(1)
  })
  it.each(['8c.6', 'C', '3c'])('warns about %s but still reads it', (n) => {
    const t = `x:d=4,o=5,b=100:${n}`
    expect(errors(t)).toEqual([])
    expect(warnings(t)).toHaveLength(1)
  })
})

describe('tidy', () => {
  it('fixes what ESPHome would misread', () => {
    expect(tidy('My Tone: D = 8, o=5 :\n8C.6, 4p ,\n d5')).toBe('My Tone:d=8,o=5,b=63:c6.,4p,d')
  })
  it('keeps notes it cannot read', () => {
    expect(tidy('x:d=4,o=5,b=100:c, zz ,c9')).toBe('x:d=4,o=5,b=100:c,zz,c9')
  })
  it('gives bare notes a header', () => {
    expect(tidy('c,8d')).toBe(':d=4,o=6,b=63:c,8d')
  })
})

describe('timeline', () => {
  it('matches the device maths, rounding down at each step', () => {
    // whole = 240000/160 = 1500, eighth = 187, dotted eighth = 187 + 93
    const t = timeline(parse(CHOCOBO))
    expect(t.map((e) => e.ms)).toEqual([375, 187, 187, 187, 187, 187, 187, 93, 280, 187, 187, 562])
    expect(t[0]).toMatchObject({ freq: 1175, at: 0 })
    expect(t[2].at).toBe(562)
  })
  it('puts a gap only between identical neighbours', () => {
    expect(timeline(parse('x:d=4,o=5,b=100:c,c,d,p,d,d')).map((e) => e.gap)).toEqual([0, 10, 0, 0, 0, 10])
  })
  it('stops at a note the device cannot play', () => {
    expect(timeline(parse('x:d=4,o=5,b=100:c,d,c9,e'))).toHaveLength(2)
  })
  it('covers C4 to B7', () => {
    expect(timeline(parse('x:d=4,o=4,b=100:c,b7')).map((e) => e.freq)).toEqual([262, 3951])
    expect(FREQUENCIES).toHaveLength(48)
  })
})

describe('edits', () => {
  const T = 'x:d=4,o=5,b=100:c, zz,8d'
  const e = { den: 8, dot: true, pitch: 28 }
  it('replaces, inserts and removes without touching the rest', () => {
    expect(replaceNote(T, 0, e)).toBe('x:d=4,o=5,b=100:8e6., zz,8d')
    expect(insertNote(T, 2, e)).toBe('x:d=4,o=5,b=100:c, zz,8d,8e6.')
    expect(insertNote(T, -1, e)).toBe('x:d=4,o=5,b=100:8e6.,c, zz,8d')
    expect(removeNote(T, 0)).toBe('x:d=4,o=5,b=100:zz,8d')
    expect(removeNote(T, 1)).toBe('x:d=4,o=5,b=100:c,8d')
    expect(removeNote('x:d=4,o=5,b=100:c', 0)).toBe('x:d=4,o=5,b=100:')
  })
  it('starts a tone from nothing', () => {
    expect(insertNote('', -1, e)).toBe(':d=4,o=6,b=63:8e.')
  })
  it('changes settings and keeps the notes', () => {
    expect(withSettings(T, { bpm: 200, name: 'a:b ' })).toBe('a b :d=4,o=5,b=200:c, zz,8d')
  })
})
