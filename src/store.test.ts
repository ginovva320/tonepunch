import { expect, it } from 'vitest'
import { noteLength, parse, tidy, timeline } from './rtttl'
import { GAMES, STARTERS } from './store'

it.each([...GAMES, ...STARTERS])('ships a clean tone: %s', (text) => {
  const tone = parse(text)
  expect(tone.issues).toEqual([])
  expect(tidy(text)).toBe(text)
  expect(timeline(tone)).toHaveLength(tone.notes.length)
})

/** Catches a dropped or mistyped length: counted by hand from the bars. Lengths are in quarter notes. */
it.each([
  ['Super Mario Bros', 24],
  ['Final Fantasy Prelude', 10],
  ['Final Fantasy Victory', 10.5],
  ['Legend of Zelda', 30],
  ["Zelda's Lullaby", 24],
  ['Song of Storms', 24],
  ['Sonic Green Hill', 14.5],
  ['Pac-Man', 8],
  ['Doom', 16],
])('%s lasts %d beats', (name, beats) => {
  const tone = parse(GAMES.find((t) => t.startsWith(name + ':'))!)
  expect(tone.notes.reduce((sum, n) => sum + noteLength(n) * 4, 0)).toBe(beats)
})
