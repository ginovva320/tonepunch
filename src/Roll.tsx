import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { PITCHES, isSharp, noteLength, pitchName, type Event, type Parsed } from './rtttl'

const WHOLE = 320 // px per whole note
const ROWS = Array.from({ length: PITCHES }, (_, i) => PITCHES - 1 - i)

type Props = {
  tone: Parsed
  selected: number | null
  nextLength: number
  playing: { events: Event[]; position: () => number } | null
  onActive: (index: number | null) => void
  onSelect: (index: number | null) => void
  onRepitch: (index: number, pitch: number) => void
  onAppend: (pitch: number) => void
  onKey: (pitch: number) => void
  onKeyDown: (e: KeyboardEvent) => void
}

export function Roll(props: Props) {
  const { tone, selected, nextLength, playing } = props
  const scroller = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const drag = useRef<number | null>(null)
  const [ghost, setGhost] = useState<{ x: number; width: number; pitch: number } | null>(null)
  const [active, setActive] = useState<number | null>(null)

  const { spans, total } = useMemo(() => {
    let x = 0
    const spans = tone.notes.map((n) => {
      const span = { x, width: noteLength(n) * WHOLE }
      x += span.width
      return span
    })
    return { spans, total: x }
  }, [tone])

  // The paper moves under the bar, as on a player piano.
  const { onActive } = props
  useLayoutEffect(() => {
    if (!playing) return
    const el = scroller.current
    let frame = 0
    let last: number | null = null
    const tick = () => {
      const now = playing.position()
      const event = playing.events.findLast((e) => e.at <= now) ?? playing.events[0]
      const span = spans[event.index]
      if (span && scroller.current) {
        const done = Math.min(1, Math.max(0, (now - event.at) / event.ms))
        scroller.current.scrollLeft = span.x + span.width * done
      }
      const index = now >= event.at ? event.index : null
      if (index !== last) {
        last = index
        setActive(index)
        onActive(index)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      setActive(null)
      if (el) el.scrollLeft = 0
      onActive(null)
    }
  }, [playing, spans, onActive])

  // Keep the selected note in sight.
  useLayoutEffect(() => {
    const el = scroller.current
    const span = selected === null ? undefined : spans[selected]
    if (!el || !span || playing) return
    const leader = parseFloat(getComputedStyle(el).getPropertyValue('--leader'))
    const keys = parseFloat(getComputedStyle(el).getPropertyValue('--keys'))
    const left = leader + span.x - el.scrollLeft
    const room = el.clientWidth - keys
    if (left < 0) el.scrollLeft = leader + span.x - 24
    else if (left + span.width + 60 > room) el.scrollLeft = leader + span.x + span.width - room * 0.7
  }, [selected, spans, playing])

  function locate(e: PointerEvent | React.MouseEvent) {
    const box = paper.current!.getBoundingClientRect()
    const leader = parseFloat(getComputedStyle(paper.current!).getPropertyValue('--leader'))
    const row = Math.floor(((e.clientY - box.top) / box.height) * PITCHES)
    const x = e.clientX - box.left - leader
    return {
      pitch: PITCHES - 1 - Math.min(PITCHES - 1, Math.max(0, row)),
      x,
      index: spans.findIndex((s) => x >= s.x && x < s.x + s.width),
    }
  }

  function hover(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || playing || drag.current !== null) return setGhost(null)
    const { x, index, pitch } = locate(e)
    if (x < 0) return setGhost(null)
    const at = index < 0 ? { x: total, width: nextLength * WHOLE } : spans[index]
    setGhost({ ...at, pitch })
  }

  function punch(e: React.MouseEvent) {
    const { x, index, pitch } = locate(e)
    if (x < 0) return props.onSelect(null)
    if (index < 0) props.onAppend(pitch)
    else if (!tone.notes[index].bad) props.onRepitch(index, pitch)
    else props.onSelect(index)
  }

  return (
    <section className="roll" aria-label="Note roll">
      <div
        className="roll-scroll"
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label="Notes. Letters add notes, left and right move between them, up and down change pitch."
        onKeyDown={props.onKeyDown}
      >
        <div className="keys">
          {ROWS.map((p) => (
            <button
              key={p}
              type="button"
              tabIndex={-1}
              className={isSharp(p) ? 'key sharp' : 'key'}
              aria-label={`Add ${pitchName(p)}`}
              onClick={() => props.onKey(p)}
              data-on={active !== null && tone.notes[active]?.pitch === p ? '' : undefined}
            >
              {p % 12 === 0 && pitchName(p)}
            </button>
          ))}
        </div>
        <div className="strip" style={{ width: `calc(var(--leader) + ${total}px + 100vw)` }}>
          <div className="leader" aria-hidden="true">
            <b>{tone.name.trim() || 'Untitled'}</b>
            <span>
              {tone.bpm} bpm
              <br />
              {tone.notes.length} {tone.notes.length === 1 ? 'note' : 'notes'}
            </span>
          </div>
          <div
            className="paper"
            ref={paper}
            onPointerMove={hover}
            onPointerLeave={() => setGhost(null)}
            onClick={punch}
          >
            {tone.notes.map((note, i) => {
              const { x, width } = spans[i]
              const state = { 'data-selected': i === selected ? '' : undefined, 'data-active': i === active ? '' : undefined }
              const left = `calc(var(--leader) + ${x}px)`
              if (note.pitch === null) {
                return <i key={i} className={note.bad ? 'gap bad' : 'gap'} style={{ left, width }} {...state} />
              }
              return (
                <i
                  key={i}
                  className="hole"
                  style={{ left, width: width - 3, top: `${((PITCHES - 1 - note.pitch) / PITCHES) * 100}%` }}
                  title={pitchName(note.pitch)}
                  {...state}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    drag.current = i
                    setGhost(null)
                    props.onSelect(i)
                  }}
                  onPointerMove={(e) => {
                    if (drag.current !== i) return
                    e.stopPropagation()
                    const { pitch } = locate(e)
                    if (pitch !== note.pitch) props.onRepitch(i, pitch)
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onPointerCancel={() => (drag.current = null)}
                />
              )
            })}
            {ghost && (
              <i
                className="ghost"
                style={{
                  left: `calc(var(--leader) + ${ghost.x}px)`,
                  width: ghost.width - 3,
                  top: `${((PITCHES - 1 - ghost.pitch) / PITCHES) * 100}%`,
                }}
              >
                <em>{pitchName(ghost.pitch)}</em>
              </i>
            )}
          </div>
        </div>
      </div>
      <div className="bar" aria-hidden="true" data-on={playing ? '' : undefined} />
    </section>
  )
}

/** A tone at thumbnail size, cropped to the notes it uses. */
export function MiniRoll({ tone }: { tone: Parsed }) {
  const pitches = tone.notes.flatMap((n) => (n.pitch === null ? [] : [n.pitch]))
  const low = Math.min(...pitches)
  const rows = Math.max(12, Math.max(...pitches) - low + 1)
  let x = 0
  const holes = tone.notes.slice(0, 64).map((n, i) => {
    const width = noteLength(n) * 100
    const at = x
    x += width
    return n.pitch === null ? null : (
      <rect key={i} x={at} y={((rows - 1 - (n.pitch - low)) / rows) * 40} width={Math.max(3, width - 3)} height={40 / rows} rx={1} />
    )
  })
  return (
    <svg viewBox={`0 0 ${Math.max(180, Math.min(x, 420))} 40`} preserveAspectRatio="none" aria-hidden="true">
      {holes}
    </svg>
  )
}
