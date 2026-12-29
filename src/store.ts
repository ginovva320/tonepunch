import { useCallback, useEffect, useReducer } from 'react'

/** Public-domain melodies and a few plain alerts, so there's something to start from. */
export const STARTERS = [
  'Für Elise:d=16,o=5,b=125:e6,d#6,e6,d#6,e6,b,d6,c6,8a,p,c,e,a,8b,p,e,g#,b,8c6,p,e,e6,d#6,e6,d#6,e6,b,d6,c6,8a,p,c,e,a,8b,p,e,c6,b,4a',
  'Ode to Joy:d=4,o=5,b=140:e,e,f,g,g,f,e,d,c,c,d,e,e.,8d,2d,e,e,f,g,g,f,e,d,c,c,d,e,d.,8c,2c',
  'Gran Vals:d=8,o=5,b=180:e6,d6,4f#,4g#,c#6,b,4d,4e,b,a,4c#,4e,2a.',
  'Doorbell:d=4,o=6,b=120:e,2c',
  'Done:d=16,o=6,b=180:c,e,g,8c7',
  'Problem:d=8,o=4,b=140:g,p,g,p,4c.',
]

/** Short riffs from well-known games. */
export const GAMES = [
  'Super Mario Bros:d=8,o=6,b=200:e,e,p,e,p,c,4e,4g,4p,4g5,4p,4c.,g5,4p,4e5.,4a5,4b5,a#5,4a5,g5.,e.,g,4a,f,g,p,4e,c,d,4b5.',
  'Mario Underground:d=8,o=5,b=200:c,c6,a4,a,a#4,a#,2p.,c,c6,a4,a,a#4,a#,2p.,f4,f,d4,d,d#4,d#,2p.,f4,f,d4,d,d#4,d#',
  'Mario Coin:d=16,o=6,b=180:b5,2e',
  'Mario 1-Up:d=16,o=6,b=125:e,g,e7,c7,d7,g7',
  'Final Fantasy Victory:d=8,o=6,b=225:c,c,c,4c.,4g#5.,4a#5.,4c,a#5,2c.',
  'Final Fantasy Prelude:d=16,o=5,b=90:c,d,e,g,c6,d6,e6,g6,c7,g6,e6,d6,c6,g,e,d,a4,b4,c,e,a,b,c6,e6,a6,e6,c6,b,a,e,c,b4,2a4',
  'Chocobo:d=8,o=5,b=160:4d6,b,g,e,d6,b,g,16b,p.,g,p,4b.',
  'Legend of Zelda:d=4,o=6,b=140:a#5,f5.,8a#5,16a#5,16c,16d,16d#,2f,8p,8f,16f.,16f#.,16g#,2a#,8p,8a#,16a#.,16g#.,16f#,8g#.,16f#,2f.,8d#.,16f,2f#,8f,8d#,8c#.,16d#,2f,8d#,8c#,8c.,16d,2e,g,2f',
  'Zelda Secret:d=16,o=5,b=125:g,f#,d#,a4,g#4,e,g#,8c6',
  "Zelda's Lullaby:d=4,o=5,b=108:2e,g,2d,8c,8d,2e,g,2d.,2e,g,2d6,c6,2g,8f,8e,2d.",
  'Song of Storms:d=8,o=5,b=170:d,f,2d6,d,f,2d6,4e6.,f6,e6,f6,e6,c6,2a,4a,4d,f,g,2a.,4a,4d,f,g,2e.',
  'Sonic Green Hill:d=4,o=6,b=140:8d,b5,8d,c#,8d,c#,2a5,p,8a5,8f#,e,8d,c#,8d,c#,2a5',
  'Tetris:d=8,o=5,b=160:4e6,b,c6,4d6,c6,b,4a,a,c6,4e6,d6,c6,4b.,c6,4d6,4e6,4c6,4a,2a,p,4d6,f6,4a6,g6,f6,4e6.,c6,4e6,d6,c6,4b,b,c6,4d6,4e6,4c6,4a,4a',
  'Pac-Man:d=16,o=5,b=105:b4,b,f#,d#,32b,f#.,8d#,c,c6,g,e,32c6,g.,8e,b4,b,f#,d#,32b,f#.,8d#,32d#,32e,f,32f,32f#,g,32g,32g#,a,8b',
  'Castlevania:d=16,o=5,b=130:e6,8e6,d6,p,4c#6.,8e,f#,g,a,8b.,8e.,8b,a,4d6.,p,e6,8e6,d6,p,4c#6.,8e,f#,g,a,8b.,8e.,8b,a,4d.',
  'Doom:d=8,o=4,b=225:e,e,e5,e,e,d5,e,e,c5,e,e,a#,e,e,b,c5,e,e,e5,e,e,d5,e,e,c5,e,e,2a#,p',
]

const TONES = 'tonepunch.tones'
const DRAFT = 'tonepunch.draft'

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T
  } catch {
    return fallback
  }
}
/** Returns false when the browser won't store it (private mode, or full). */
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export const readTones = () => {
  const tones = read<unknown>(TONES, [])
  return Array.isArray(tones) ? tones.filter((t): t is string => typeof t === 'string') : []
}
export const writeTones = (tones: string[]) => write(TONES, tones)

export const linkTo = (text: string) => `${location.origin}${location.pathname}#${encodeURIComponent(text)}`

/** Reads a tone from a shared link, then clears it so the address doesn't go stale while editing. */
export function takeLinked() {
  if (location.hash.length < 2) return null
  let text: string | null = null
  try {
    text = decodeURIComponent(location.hash.slice(1))
  } catch {
    // A damaged link: open the app as usual.
  }
  history.replaceState(null, '', location.pathname + location.search)
  return text
}

type History = { past: string[]; text: string; future: string[]; tag: string; at: number }
type Action = { type: 'set'; text: string; tag: string; at: number } | { type: 'undo' } | { type: 'redo' }

function reduce(h: History, a: Action): History {
  if (a.type === 'undo') {
    const text = h.past.at(-1)
    return text === undefined ? h : { past: h.past.slice(0, -1), text, future: [h.text, ...h.future], tag: '', at: 0 }
  }
  if (a.type === 'redo') {
    const [text, ...future] = h.future
    return text === undefined ? h : { past: [...h.past, h.text], text, future, tag: '', at: 0 }
  }
  if (a.text === h.text) return h
  // A run of the same kind of edit (typing, dragging) is one step to undo.
  const merge = a.tag !== '' && a.tag === h.tag && a.at - h.at < 900
  return { past: merge ? h.past : [...h.past.slice(-199), h.text], text: a.text, future: [], tag: a.tag, at: a.at }
}

export function useToneText(initial: () => string) {
  const [h, dispatch] = useReducer(reduce, null, () => ({ past: [], text: initial(), future: [], tag: '', at: 0 }))
  useEffect(() => void write(DRAFT, h.text), [h.text])
  return {
    text: h.text,
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
    set: useCallback((text: string, tag = '') => dispatch({ type: 'set', text, tag, at: Date.now() }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
  }
}

export const initialText = () => {
  const linked = takeLinked()
  if (linked !== null) return linked
  const draft = read<unknown>(DRAFT, null)
  return typeof draft === 'string' && draft ? draft : STARTERS[0]
}

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // The clipboard API needs HTTPS; this older way also works on a plain http:// address.
    const active = document.activeElement
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    if (active instanceof HTMLElement) active.focus()
    return ok
  }
}
