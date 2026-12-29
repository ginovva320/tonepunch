import { useCallback, useEffect, useReducer } from 'react'

/** Public-domain melodies and a few plain alerts, so there's something to start from. */
export const STARTERS = [
  'Für Elise:d=16,o=5,b=125:e6,d#6,e6,d#6,e6,b,d6,c6,8a,p,c,e,a,8b,p,e,g#,b,8c6,p,e,e6,d#6,e6,d#6,e6,b,d6,c6,8a,p,c,e,a,8b,p,e,c6,b,4a',
  'Korobeiniki:d=8,o=5,b=160:4e6,b,c6,4d6,c6,b,4a,a,c6,4e6,d6,c6,4b.,c6,4d6,4e6,4c6,4a,2a,p,4d6,f6,4a6,g6,f6,4e6.,c6,4e6,d6,c6,4b,b,c6,4d6,4e6,4c6,4a,4a',
  'Ode to Joy:d=4,o=5,b=140:e,e,f,g,g,f,e,d,c,c,d,e,e.,8d,2d,e,e,f,g,g,f,e,d,c,c,d,e,d.,8c,2c',
  'Gran Vals:d=8,o=5,b=180:e6,d6,4f#,4g#,c#6,b,4d,4e,b,a,4c#,4e,2a.',
  'Doorbell:d=4,o=6,b=120:e,2c',
  'Done:d=16,o=6,b=180:c,e,g,8c7',
  'Problem:d=8,o=4,b=140:g,p,g,p,4c.',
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
