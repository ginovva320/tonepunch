# Tonepunch

https://ginovva320.github.io/tonepunch/

Write RTTTL ringtones and hear them in the browser. It's a static page with no backend; saved tones stay in the browser's local storage.

```bash
npm install
npm run dev      # http://localhost:4410, or HOST=<address> npm run dev
npm test
npm run build    # static files in dist/, works from any path
```

- `src/rtttl.ts`: parsing, editing and timing. Limits, frequencies and rounding follow ESPHome's `rtttl` component, so the preview matches the device.
- `src/player.ts`: Web Audio playback (square wave for a buzzer, sine for a speaker).
- `src/Roll.tsx`: the note roll.

Converting audio files is not built. It would need to produce a `Tone` and pass it to `serialize`.
