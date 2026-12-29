/**
 * RTTTL parsing, editing and timing. No UI or audio in here.
 *
 * Timing and limits follow ESPHome's rtttl component (components/rtttl/rtttl.cpp), so the
 * preview matches what a buzzer will play. The parser accepts more than ESPHome does, and
 * reports every place where the device would do something different from what was meant.
 */

export type Note = {
  /** 1 = whole, 4 = quarter, ... */
  den: number
  dot: boolean
  /** Semitones above C4 (0 = C4, 47 = B7), or null for a rest. */
  pitch: number | null
}

export type ParsedNote = Note & {
  start: number
  end: number
  /** The device can't play this note, and playback ends when it gets here. */
  bad: boolean
}

export type Issue = { level: 'error' | 'warning'; message: string; start: number; end: number }

export type Settings = { name: string; den: number; octave: number; bpm: number }
export type Tone = Settings & { notes: Note[] }
export type Parsed = Settings & {
  notes: ParsedNote[]
  issues: Issue[]
  /** False when the header is broken and the device would refuse the whole tone. */
  playable: boolean
  /** Where the notes begin in the text. */
  body: number
}

export const DENOMINATORS = [1, 2, 4, 8, 16, 32]
export const MIN_OCTAVE = 4
export const MAX_OCTAVE = 7
export const PITCHES = 48
export const MIN_BPM = 4
export const MAX_BPM = 900
export const MAX_NAME = 63
const DEFAULTS = { den: 4, octave: 6, bpm: 63 }

const NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b']
const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 }

/** The device's own integer frequency table, C4 to B7. */
// prettier-ignore
export const FREQUENCIES = [
  262, 277, 294, 311, 330, 349, 370, 392, 415, 440, 466, 494,
  523, 554, 587, 622, 659, 698, 740, 784, 831, 880, 932, 988,
  1047, 1109, 1175, 1245, 1319, 1397, 1480, 1568, 1661, 1760, 1865, 1976,
  2093, 2217, 2349, 2489, 2637, 2794, 2960, 3136, 3322, 3520, 3729, 3951,
]

export const pitchName = (pitch: number) => NAMES[pitch % 12].toUpperCase() + (Math.floor(pitch / 12) + MIN_OCTAVE)
export const isSharp = (pitch: number) => NAMES[pitch % 12].length === 2

export function parse(text: string): Parsed {
  const issues: Issue[] = []
  const report = (level: Issue['level'], message: string, start: number, end: number) =>
    issues.push({ level, message, start, end })
  const out: Parsed = { name: '', ...DEFAULTS, notes: [], issues, playable: true, body: 0 }

  const first = text.indexOf(':')
  const second = first < 0 ? -1 : text.indexOf(':', first + 1)
  let body = 0

  if (second < 0) {
    out.playable = false
    report('error', 'A tone needs three parts: name:settings:notes', 0, text.length)
    if (first >= 0) {
      out.name = text.slice(0, first)
      body = first + 1
    }
  } else {
    out.name = text.slice(0, first)
    if (first > MAX_NAME) {
      out.playable = false
      report('error', `The name is over ${MAX_NAME} characters`, 0, first)
    }
    parseSettings(text, first + 1, second, out, report)
    body = second + 1
  }
  out.body = body

  for (const m of text.slice(body).matchAll(/[^,]+/g)) {
    const raw = m[0]
    const token = raw.trim()
    if (!token) continue
    const start = body + m.index + (raw.length - raw.trimStart().length)
    out.notes.push(parseNote(token, start, out, report))
  }
  return out
}

type Report = (level: Issue['level'], message: string, start: number, end: number) => void

function parseSettings(text: string, start: number, end: number, out: Parsed, report: Report) {
  const seen = new Set<string>()
  for (const m of text.slice(start, end).matchAll(/[^,]+/g)) {
    const at = start + m.index
    const to = at + m[0].length
    const kv = /^\s*([a-z])\s*=\s*(\d+)\s*$/i.exec(m[0])
    const key = kv?.[1].toLowerCase()
    if (!kv || !key || !'dob'.includes(key)) {
      if (m[0].trim()) report('warning', `“${m[0].trim()}” isn't a setting, so it's ignored`, at, to)
      continue
    }
    seen.add(key)
    const value = Number(kv[2])
    const refuse = (message: string) => {
      out.playable = false
      report('error', message, at, to)
    }
    if (key === 'd') {
      if (DENOMINATORS.includes(value)) out.den = value
      else refuse('d must be 1, 2, 4, 8, 16 or 32')
    } else if (key === 'o') {
      if (value >= MIN_OCTAVE && value <= MAX_OCTAVE) out.octave = value
      else refuse('o must be 4 to 7')
    } else if (value >= MIN_BPM && value <= MAX_BPM) out.bpm = value
    else refuse(`b must be ${MIN_BPM} to ${MAX_BPM}`)
    if (!/^\s*[dob]=\d+\s*$/.test(m[0])) {
      report('warning', 'Settings need to be lower case with no spaces around “=”', at, to)
    }
  }
  const missing = [
    !seen.has('d') && 'd=4',
    !seen.has('o') && 'o=6',
    !seen.has('b') && 'b=63',
  ].filter(Boolean)
  if (missing.length) report('warning', `Not set, so the default is used: ${missing.join(', ')}`, start, end)
}

function parseNote(token: string, start: number, defaults: Settings, report: Report): ParsedNote {
  const end = start + token.length
  const note: ParsedNote = { den: defaults.den, dot: false, pitch: null, start, end, bad: false }
  const m = /^(\d*)([a-hp])(#?)(\.?)(\d*)(\.?)$/i.exec(token)
  if (!m) {
    note.bad = true
    report('error', `“${token}” isn't a note`, start, end)
    return note
  }
  const [, den, letter, sharp, earlyDot, octave, lateDot] = m
  if (den) {
    const value = Number(den)
    if (value < 1 || value > 255) {
      note.bad = true
      report('error', `“${token}”: the length must be 1, 2, 4, 8, 16 or 32`, start, end)
      return note
    }
    note.den = value
    if (!DENOMINATORS.includes(value)) {
      report('warning', `“${token}”: 1/${value} isn't a standard length. ESPHome plays it, other players may not`, start, end)
    }
  }
  note.dot = Boolean(earlyDot || lateDot)
  if (earlyDot && octave) {
    report('warning', `“${token}”: the dot has to go after the octave, or ESPHome misreads it`, start, end)
  }
  if (letter !== letter.toLowerCase()) {
    report('warning', `“${token}”: ESPHome plays capital letters as silence`, start, end)
  }
  const lower = letter.toLowerCase()
  if (lower === 'p') return note

  const o = octave ? Number(octave) : defaults.octave
  const pitch = (o - MIN_OCTAVE) * 12 + LETTERS[lower] + (sharp ? 1 : 0)
  if (o < MIN_OCTAVE || o > MAX_OCTAVE || pitch >= PITCHES) {
    note.bad = true
    report('error', `“${token}” is out of range. Notes run from C4 to B7`, start, end)
    return note
  }
  note.pitch = pitch
  return note
}

function noteText(note: Note, settings: Settings): string {
  const den = note.den === settings.den ? '' : note.den
  const dot = note.dot ? '.' : ''
  if (note.pitch === null) return `${den}p${dot}`
  const octave = Math.floor(note.pitch / 12) + MIN_OCTAVE
  return `${den}${NAMES[note.pitch % 12]}${octave === settings.octave ? '' : octave}${dot}`
}

/** Canonical RTTTL: every player should read it the same way. */
export function serialize(tone: Tone): string {
  const name = tone.name.replace(/[:\r\n]/g, ' ').trim().slice(0, MAX_NAME)
  return `${name}:d=${tone.den},o=${tone.octave},b=${tone.bpm}:${tone.notes.map((n) => noteText(n, tone)).join(',')}`
}

/** Tidies text without losing anything: notes that can't be read are left exactly as typed. */
export function tidy(text: string): string {
  const p = parse(text)
  const head = serialize({ ...p, notes: [] })
  return head + p.notes.map((n) => (n.bad ? text.slice(n.start, n.end) : noteText(n, p))).join(',')
}

// Edits work on the text itself, so anything the user typed elsewhere stays as they typed it.

/** Rewrites the header, adding one if it's missing or broken. */
export function withSettings(text: string, patch: Partial<Settings>): string {
  const p = parse(text)
  const next = { ...p, ...patch }
  const name = next.name.replace(/[:\r\n]/g, ' ').slice(0, MAX_NAME)
  return `${name}:d=${next.den},o=${next.octave},b=${next.bpm}:${text.slice(p.body)}`
}

export function replaceNote(text: string, index: number, note: Note): string {
  const p = parse(text)
  const old = p.notes[index]
  return text.slice(0, old.start) + noteText(note, p) + text.slice(old.end)
}

/** Inserts after `index`. Use -1 for the very start. */
export function insertNote(text: string, index: number, note: Note): string {
  const source = parse(text).playable ? text : withSettings(text, {})
  const p = parse(source)
  const token = noteText(note, p)
  if (p.notes.length === 0) return source.slice(0, p.body) + token
  if (index < 0) return source.slice(0, p.body) + token + ',' + source.slice(p.body)
  const at = p.notes[index].end
  return source.slice(0, at) + ',' + token + source.slice(at)
}

export function removeNote(text: string, index: number): string {
  const { notes, body } = parse(text)
  if (notes.length === 1) return text.slice(0, body)
  return index === 0
    ? text.slice(0, notes[0].start) + text.slice(notes[1].start)
    : text.slice(0, notes[index - 1].end) + text.slice(notes[index].end)
}

/** Length as a fraction of a whole note, for drawing. */
export const noteLength = (n: Note) => (n.dot ? 1.5 : 1) / n.den

export type Event = { index: number; freq: number; at: number; ms: number; gap: number }

const GAP_MS = 10

/** What the device does, in whole milliseconds. Stops at the first note it can't play. */
export function timeline(tone: Parsed): Event[] {
  if (!tone.playable) return []
  const whole = Math.floor(240000 / tone.bpm)
  const events: Event[] = []
  let at = 0
  let previous = 0
  for (const [index, note] of tone.notes.entries()) {
    if (note.bad) break
    let ms = Math.floor(whole / note.den)
    if (note.dot) ms += Math.floor(ms / 2)
    const freq = note.pitch === null ? 0 : FREQUENCIES[note.pitch]
    // The same note twice in a row gets a short break, or it would sound like one long note.
    const gap = freq !== 0 && freq === previous && ms > GAP_MS ? GAP_MS : 0
    events.push({ index, freq, at, ms, gap })
    at += ms
    previous = freq
  }
  return events
}
