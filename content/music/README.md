# Music

The game's three background tracks, made in the Gemini app from the prompts
below and saved here as MP3s (not committed: `npm run music` readies the game's
copies in `public/music/`):

| File | Plays |
|---|---|
| `start.mp3` | The start screen |
| `gameplay.mp3` | The intercept, part 2 included |
| `ending.mp3` | After the ending's clip (under its still, if it has no clip yet), on the card and the result |

The music stays out of the way: soothing, nothing catchy, low and warm, so the
machine's own clicks and clacks stay on top ([gameplay](../../docs/gameplay.md#music)).

## Remaking a track

1. In the Gemini app, set **Vocals: Instrumental**. A short track (about 1 minute)
   is enough, but a full one (2–3 minutes, the Pro model) comes round less often.
   The current three are full tracks.
2. Paste its prompt. Listen to each take quietly while doing something else: if
   you notice it, or catch yourself humming it, make it again. The most even take
   is the right one.
3. Download it as MP3 and save it here under its name above.
4. Run `npm run music`. It finds where the music plays steady (past a quiet
   lead-in, before the fade at the end) and a loop in it: two moments that sound
   alike, crossfaded so the join never shows. It evens out the loudness and writes
   `public/music/<name>.m4a` (mono AAC, about 1.5 MB) and the loop points in
   `src/client/music.json`. It prints how alike the loop's two ends are (1 is the
   same sound), and writes the join to listen to in `.cache/music/<name>-join.wav`:
   10 seconds into it and 10 out. If the join shows, try another take.

## The prompts

### start

```text
Compose a slow, quiet ambient instrumental for the start screen of a calm puzzle game about breaking Enigma codes at Bletchley Park, England, in the winter of 1940. The feeling: late at night in a wooden hut, lamplight, the hush before the work begins. Soft, sustained low strings, a cello and a viola played very gently and muted, hold long warm chords that change slowly. A felt piano, soft and far away, plays only a few single notes now and then, with long silences between them, never forming a tune you could hum. A minor key, around 60 BPM, but with no felt beat or rhythm. Very faint warm tape hiss far in the background. Calm and even from start to finish: no intro, no build-up, no climax and no ending, the same gentle level all the way through so it can loop without a seam. Mixed soft and distant, as if it's playing in another room. Avoid drums, percussion, ticking, choir or voices, brass, synth leads, bright high notes, sudden accents and any catchy melody.
```

### gameplay

```text
Compose a calm, unobtrusive ambient instrumental to sit under a puzzle game while the player concentrates on decoding messages on an Enigma machine at Bletchley Park in 1940. It should feel like steady, quiet focus on a long night shift, and stay in the background without ever pulling attention. Keep everything in the low and middle register, dark, warm and rounded, leaving the high range empty, because the game's own typing clicks and rotor clacks need that space. Soft sustained strings and a warm pad hold slow chords that shift every few bars, with no sense of tension or urgency. Underneath, a very soft, slow pulse from a muted low piano note or a gently plucked double bass, around 70 BPM, quiet enough to feel more than hear. No melody, no motif that repeats in a way you'd remember, no hooks. Flat and level dynamics the whole way: no intro, no build, no drop, no climax and no ending, so it loops seamlessly. Avoid drums, hi-hats, ticking or clock sounds, Morse code beeps, typewriter sounds, bells, bright piano, choir or voices, brass, synth leads and anything sharp or sudden.
```

### ending

```text
Compose a gentle, slow ambient instrumental that plays after the ending of a puzzle game about codebreakers at Bletchley Park in 1940, while the player looks over how their day went. The feeling: the long night shift is over and grey dawn light comes through the hut window; quiet, settled and a little wistful. It must suit a good outcome, a bad one or a strange one equally, so it is neither triumphant nor sad, just calm and resolved. Warm, soft piano chords played very gently with lots of space, over long, slow swells of low strings that rise and fall like breathing. Around 55 BPM with no felt beat, in a soft key that leans warm, with a touch of minor colour. No melody you could hum, no big moments. Even and steady all the way through: no intro, no build, no final chord and no fade-out, so it loops seamlessly. Mixed soft and distant. Avoid drums, percussion, choir or voices, brass fanfares, bright bells, sudden accents and any catchy tune.
```
