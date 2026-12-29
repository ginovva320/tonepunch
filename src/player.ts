import type { Event } from './rtttl'

/** buzzer: a square wave, like a piezo on a PWM pin. speaker: ESPHome's sine wave with soft edges. */
export type Voice = 'buzzer' | 'speaker'

const LEVEL: Record<Voice, number> = { buzzer: 0.12, speaker: 0.4 }
const EDGE: Record<Voice, number> = { buzzer: 0, speaker: 0.002 }
const LEAD_IN = 0.08

export class Player {
  private ctx?: AudioContext
  private osc?: OscillatorNode
  private startedAt = 0

  /** Must be called from a click or key press, or the browser keeps the audio suspended. */
  private context() {
    this.ctx ??= new AudioContext()
    if (this.ctx.state !== 'running') void this.ctx.resume()
    return this.ctx
  }

  play(events: Event[], voice: Voice, onEnd: () => void) {
    this.stop()
    const last = events.at(-1)
    if (!last) return
    const ctx = this.context()
    const offset = events[0].at
    this.startedAt = ctx.currentTime + LEAD_IN - offset / 1000
    const osc = schedule(ctx, events, voice, this.startedAt)
    osc.onended = () => {
      if (this.osc !== osc) return
      this.osc = undefined
      onEnd()
    }
    osc.start()
    osc.stop(this.startedAt + (last.at + last.ms) / 1000)
    this.osc = osc
  }

  /** One short note, for feedback while editing. */
  blip(freq: number, voice: Voice) {
    if (!this.osc) this.play([{ index: 0, freq, at: 0, ms: 140, gap: 0 }], voice, () => {})
  }

  stop() {
    const osc = this.osc
    this.osc = undefined
    osc?.stop()
    osc?.disconnect()
  }

  /** Milliseconds into the tone, as heard. */
  position() {
    if (!this.ctx) return 0
    return (this.ctx.currentTime - (this.ctx.outputLatency || 0) - this.startedAt) * 1000
  }
}

export function schedule(ctx: BaseAudioContext, events: Event[], voice: Voice, startedAt: number) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = voice === 'buzzer' ? 'square' : 'sine'
  osc.connect(gain).connect(ctx.destination)
  gain.gain.value = 0
  const level = LEVEL[voice]
  const edge = EDGE[voice]
  for (const e of events) {
    const on = startedAt + (e.at + e.gap) / 1000
    const off = startedAt + (e.at + e.ms) / 1000
    if (e.gap) gain.gain.setValueAtTime(0, startedAt + e.at / 1000)
    if (!e.freq) {
      gain.gain.setValueAtTime(0, on)
      continue
    }
    osc.frequency.setValueAtTime(e.freq, on)
    if (edge) {
      gain.gain.setValueAtTime(0, on)
      gain.gain.linearRampToValueAtTime(level, on + edge)
      gain.gain.setValueAtTime(level, Math.max(on + edge, off - edge))
      gain.gain.linearRampToValueAtTime(0, off)
    } else {
      gain.gain.setValueAtTime(level, on)
    }
  }
  return osc
}
