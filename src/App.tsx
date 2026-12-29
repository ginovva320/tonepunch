import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Player, type Voice } from './player'
import { MiniRoll, Roll } from './Roll'
import {
  DENOMINATORS, FREQUENCIES, MAX_BPM, MAX_NAME, MIN_BPM, PITCHES, insertNote, noteLength, parse, pitchName, removeNote,
  replaceNote, tidy, timeline, withSettings, type Event, type Note, type Parsed,
} from './rtttl'
import { GAMES, STARTERS, copy, initialText, linkTo, readTones, takeLinked, useToneText, writeTones } from './store'

const LETTER_STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
// 16 and 32 don't fit on one key, so they use 6 and 3.
const LENGTH_KEYS: Record<string, number> = { '1': 1, '2': 2, '4': 4, '8': 8, '6': 16, '3': 32 }

type Notice = { message: string; undo?: () => void }

export function App() {
  const [player] = useState(() => new Player())
  const { text, set, undo, redo, canUndo, canRedo } = useToneText(initialText)
  const tone = useMemo(() => parse(text), [text])
  const [selection, setSelection] = useState<number | null>(null)
  const selected = selection !== null && selection < tone.notes.length ? selection : null
  const [length, setLength] = useState({ den: 8, dot: false })
  const [voice, setVoice] = useState<Voice>('buzzer')
  const [playing, setPlaying] = useState<{ events: Event[]; position: () => number } | null>(null)
  const [active, setActive] = useState<number | null>(null)
  const [saved, setSaved] = useState(readTones)
  // Bumped when a different tone is opened, to put the roll back at the start.
  const [opened, setOpened] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)

  const stop = useCallback(() => {
    player.stop()
    setPlaying(null)
  }, [player])

  const play = useCallback(
    (from = 0, source: Parsed = tone) => {
      const events = timeline(source).filter((e) => e.index >= from)
      if (!events.length) return
      player.play(events, voice, () => setPlaying(null))
      setPlaying({ events, position: () => player.position() })
    },
    [player, tone, voice],
  )

  /** Every edit goes through here. The old sound no longer matches, so it stops. */
  const edit = useCallback(
    (next: string, tag = '') => {
      stop()
      set(next, tag)
    },
    [set, stop],
  )

  const step = (move: () => void) => {
    stop()
    move()
  }

  useEffect(() => () => player.stop(), [player])

  useEffect(() => {
    const open = () => {
      const linked = takeLinked()
      if (linked !== null) edit(linked)
    }
    addEventListener('hashchange', open)
    return () => removeEventListener('hashchange', open)
  }, [edit])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.undo ? 7000 : 2500)
    return () => clearTimeout(timer)
  }, [notice])

  const sound = (pitch: number | null) => {
    if (pitch !== null) player.blip(FREQUENCIES[pitch], voice)
  }

  function select(index: number | null) {
    setSelection(index)
    const note = index === null ? undefined : tone.notes[index]
    if (note && !note.bad) setLength({ den: note.den, dot: note.dot })
  }

  function add(pitch: number | null, after = selected ?? tone.notes.length - 1) {
    edit(insertNote(text, after, { ...length, pitch }))
    setSelection(after + 1)
    sound(pitch)
  }

  function change(index: number, patch: Partial<Note>, tag = '') {
    const { den, dot, pitch } = tone.notes[index]
    const next = { den, dot, pitch, ...patch }
    edit(replaceNote(text, index, next), tag)
    setSelection(index)
    if (patch.pitch !== undefined) sound(next.pitch)
  }

  function remove() {
    if (selected === null) return
    edit(removeNote(text, selected))
    setSelection(tone.notes.length > 1 ? Math.max(0, selected - 1) : null)
  }

  function changeLength(patch: Partial<typeof length>) {
    const next = { ...length, ...patch }
    setLength(next)
    // Leave a note that can't be read as the user typed it.
    if (selected !== null && !tone.notes[selected].bad) change(selected, next)
  }

  function shift(by: number) {
    const pitch = selected === null ? null : tone.notes[selected].pitch
    if (selected === null || pitch === null) return
    change(selected, { pitch: Math.min(PITCHES - 1, Math.max(0, pitch + by)) }, `pitch${selected}`)
  }

  /** The nearest note with this letter to the one before it, so melodies stay in one place. */
  function typeLetter(letter: string) {
    const before = tone.notes.slice(0, (selected ?? tone.notes.length - 1) + 1)
    const near = before.findLast((n) => n.pitch !== null)?.pitch ?? 12
    let pitch = LETTER_STEPS[letter] + Math.round((near - LETTER_STEPS[letter]) / 12) * 12
    if (pitch < 0) pitch += 12
    if (pitch >= PITCHES) pitch -= 12
    add(pitch)
  }

  function rollKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key.toLowerCase()
    const count = tone.notes.length
    if (key in LETTER_STEPS) typeLetter(key)
    else if (key === 'p') add(null)
    else if (key in LENGTH_KEYS) changeLength({ den: LENGTH_KEYS[key] })
    else if (key === '.') changeLength({ dot: !length.dot })
    else if (key === '#') shift(1)
    else if (key === 'arrowup') shift(e.shiftKey ? 12 : 1)
    else if (key === 'arrowdown') shift(e.shiftKey ? -12 : -1)
    else if (key === 'arrowleft' && count) select(selected === null ? count - 1 : Math.max(0, selected - 1))
    else if (key === 'arrowright' && count) select(selected === null ? 0 : Math.min(count - 1, selected + 1))
    else if (key === 'backspace' || key === 'delete') remove()
    else if (key === 'escape') setSelection(null)
    else return
    e.preventDefault()
  }

  // Rebound every render so the shortcuts always see the current tone.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        step(e.shiftKey ? redo : undo)
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        if (playing) stop()
        else play()
      } else if (e.key === ' ' && !target.closest('input, textarea, button, a, summary')) {
        e.preventDefault()
        if (playing) stop()
        else play()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  function open(next: string, andPlay = false) {
    edit(next)
    setSelection(null)
    setOpened((n) => n + 1)
    if (andPlay) play(0, parse(next))
  }

  function store(tones: string[]) {
    setSaved(tones)
    return writeTones(tones)
  }

  function save() {
    const name = parse(ready).name
    const at = saved.findIndex((t) => parse(t).name === name)
    const before = saved
    const ok = store(at < 0 ? [ready, ...saved] : saved.with(at, ready))
    if (!ok) setNotice({ message: "This browser won't let the page store tones" })
    else if (at < 0) setNotice({ message: `Saved “${name}” in this browser` })
    else setNotice({ message: `Replaced “${name}”`, undo: () => store(before) })
  }

  function forget(index: number) {
    const before = saved
    store(saved.toSpliced(index, 1))
    setNotice({ message: `Deleted “${parse(saved[index]).name}”`, undo: () => store(before) })
  }

  async function copyAs(value: string, message: string) {
    setNotice({ message: (await copy(value)) ? message : "The browser blocked copying. Select the text and copy it by hand" })
  }

  const hasErrors = tone.issues.some((i) => i.level === 'error')
  const ready = tidy(withSettings(text, { name: tone.name.trim() || 'Untitled' }))
  const empty = tone.notes.length === 0
  const canPlay = timeline(tone).length > 0
  const current = selected === null ? undefined : tone.notes[selected]

  return (
    <div className="app">
      <header>
        <h1>Tonepunch</h1>
        <input
          className="name"
          aria-label="Tone name"
          placeholder="Name this tone"
          value={tone.name}
          maxLength={MAX_NAME}
          spellCheck={false}
          onChange={(e) => edit(withSettings(text, { name: e.target.value }), 'name')}
        />
        <Tempo bpm={tone.bpm} onChange={(bpm) => edit(withSettings(text, { bpm }), 'bpm')} />
      </header>

      <div className="tools" role="toolbar" aria-label="Playback and notes">
        <button type="button" className="play" disabled={!canPlay && !playing} onClick={() => (playing ? stop() : play())}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={playing ? 'M3 3h10v10H3z' : 'M3 1.5v13l11-6.5z'} />
          </svg>
          {playing ? 'Stop' : 'Play'}
        </button>
        <button type="button" disabled={selected === null || !!playing} onClick={() => play(selected ?? 0)}>
          Play from selection
        </button>
        <Choice
          label="Sound"
          value={voice}
          options={[['buzzer', 'Buzzer'], ['speaker', 'Speaker']]}
          onChange={(v) => {
            stop()
            setVoice(v)
          }}
        />
        <span className="spring" />
        <Choice
          label={selected === null ? 'Length of the next note' : 'Length of the selected note'}
          value={length.den}
          options={DENOMINATORS.map((d) => [d, d === 1 ? '1' : `1/${d}`])}
          onChange={(den) => changeLength({ den })}
        />
        <button type="button" aria-pressed={length.dot} onClick={() => changeLength({ dot: !length.dot })}>
          Dotted
        </button>
        <button type="button" onClick={() => add(null)}>Add rest</button>
        <button type="button" className="square" aria-label="Pitch up" disabled={current?.pitch == null} onClick={() => shift(1)}>↑</button>
        <button type="button" className="square" aria-label="Pitch down" disabled={current?.pitch == null} onClick={() => shift(-1)}>↓</button>
        <button type="button" disabled={selected === null} onClick={remove}>Delete</button>
        <button type="button" disabled={!canUndo} onClick={() => step(undo)}>Undo</button>
        <button type="button" disabled={!canRedo} onClick={() => step(redo)}>Redo</button>
      </div>

      <Roll
        key={opened}
        tone={tone}
        selected={selected}
        nextLength={noteLength({ ...length, pitch: null })}
        playing={playing}
        onActive={setActive}
        onSelect={select}
        onRepitch={(i, pitch) => change(i, { pitch }, `pitch${i}`)}
        onAppend={(pitch) => add(pitch, tone.notes.length - 1)}
        onKey={add}
        onKeyDown={rollKey}
      />
      <p className="hint">
        {current
          ? `Note ${selected! + 1}: ${current.bad ? "can't be read" : current.pitch === null ? 'rest' : pitchName(current.pitch)}.`
          : 'Click the paper to punch a note, or drag a hole to move it.'}
        <span> With the roll focused: A to G add notes, P a rest, arrows move and change pitch, space plays.</span>
      </p>

      <main>
        <section className="source">
          <label htmlFor="rtttl">RTTTL</label>
          <div className="editor">
            <pre aria-hidden="true">
              <Marked text={text} tone={tone} active={active} selected={selected} />{' '}
            </pre>
            <textarea
              id="rtttl"
              ref={editor}
              value={text}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="Paste a ringtone here"
              aria-describedby="issues"
              onChange={(e) => edit(e.target.value, 'typing')}
              onSelect={(e) => {
                if (document.activeElement !== e.currentTarget) return
                const caret = e.currentTarget.selectionStart
                const at = tone.notes.findIndex((n) => caret >= n.start && caret <= n.end)
                if (at !== (selected ?? -1)) select(at < 0 ? null : at)
              }}
            />
          </div>
          <div id="issues" aria-live="polite">
            {tone.issues.length > 0 && (
              <ul className="issues">
                {tone.issues.slice(0, 5).map((issue, i) => (
                  <li key={i} data-level={issue.level}>
                    <button
                      type="button"
                      onClick={() => {
                        editor.current?.focus()
                        editor.current?.setSelectionRange(issue.start, issue.end)
                        const at = tone.notes.findIndex((n) => n.start === issue.start && n.end === issue.end)
                        select(at < 0 ? null : at)
                      }}
                    >
                      {issue.message}
                    </button>
                  </li>
                ))}
                {tone.issues.length > 5 && <li>and {tone.issues.length - 5} more</li>}
              </ul>
            )}
            {tone.issues.length > 0 && tidy(text) !== text && (
              <button type="button" onClick={() => edit(tidy(text))}>Fix what can be fixed</button>
            )}
          </div>
          <div className="actions">
            <button type="button" className="primary" disabled={empty} onClick={() => copyAs(ready, hasErrors ? 'Copied, but it still has errors' : 'Copied RTTTL')}>
              Copy RTTTL
            </button>
            <button type="button" disabled={empty} onClick={() => copyAs(`- rtttl.play: ${JSON.stringify(ready)}`, 'Copied ESPHome action')}>
              Copy for ESPHome
            </button>
            <button type="button" disabled={empty} onClick={() => copyAs(linkTo(ready), 'Copied link')}>Copy link</button>
            <button type="button" disabled={empty} onClick={save}>Save</button>
            <button type="button" onClick={() => open(`:d=8,o=5,b=${tone.bpm}:`)}>New tone</button>
          </div>
        </section>

        <section className="shelf">
          {saved.length > 0 && (
            <>
              <h2>Saved in this browser</h2>
              <ul>
                {saved.map((t, i) => (
                  <Slip key={t} text={t} onOpen={() => open(t, true)}>
                    <button type="button" className="forget" aria-label={`Delete ${parse(t).name}`} onClick={() => forget(i)}>×</button>
                  </Slip>
                ))}
              </ul>
            </>
          )}
          <h2>Video games</h2>
          <ul>
            {GAMES.map((t) => <Slip key={t} text={t} onOpen={() => open(t, true)} />)}
          </ul>
          <h2>Classics and alerts</h2>
          <ul>
            {STARTERS.map((t) => <Slip key={t} text={t} onOpen={() => open(t, true)} />)}
          </ul>
        </section>
      </main>

      <div className="notice" role="status">
        {notice && (
          <p>
            {notice.message}
            {notice.undo && (
              <button type="button" onClick={() => { notice.undo?.(); setNotice(null) }}>Undo</button>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

function Slip({ text, onOpen, children }: { text: string; onOpen: () => void; children?: ReactNode }) {
  const tone = useMemo(() => parse(text), [text])
  return (
    <li className="slip">
      <button type="button" onClick={onOpen}>
        <MiniRoll tone={tone} />
        <span>{tone.name}</span>
      </button>
      {children}
    </li>
  )
}

function Tempo({ bpm, onChange }: { bpm: number; onChange: (bpm: number) => void }) {
  // Holds half-typed numbers, such as the “1” on the way to “120”.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="tempo">
      <label htmlFor="bpm">Tempo</label>
      <input type="range" aria-label="Tempo slider" min={40} max={300} value={bpm} onChange={(e) => onChange(Number(e.target.value))} />
      <input
        id="bpm"
        type="number"
        min={MIN_BPM}
        max={MAX_BPM}
        value={draft ?? bpm}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value)
          const value = Number(e.target.value)
          if (Number.isInteger(value) && value >= MIN_BPM && value <= MAX_BPM) onChange(value)
        }}
      />
      <span>bpm</span>
    </div>
  )
}

function Choice<T extends string | number>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="group" aria-label={props.label}>
      {props.options.map(([value, label]) => (
        <button key={value} type="button" aria-pressed={value === props.value} onClick={() => props.onChange(value)}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** The same text as the textarea on top of it, with notes and problems marked. */
function Marked({ text, tone, active, selected }: { text: string; tone: Parsed; active: number | null; selected: number | null }) {
  const parts: ReactNode[] = []
  let at = 0
  tone.notes.forEach((note, i) => {
    parts.push(text.slice(at, note.start))
    const warned = tone.issues.some((x) => x.start === note.start && x.end === note.end)
    parts.push(
      <mark
        key={i}
        className={note.bad ? 'bad' : warned ? 'warned' : note.pitch === null ? 'rest' : undefined}
        data-active={i === active ? '' : undefined}
        data-selected={i === selected ? '' : undefined}
      >
        {text.slice(note.start, note.end)}
      </mark>,
    )
    at = note.end
  })
  parts.push(text.slice(at))
  return parts
}
