# Tech stack

Commands for running, testing and deploying are in the [README](../README.md). This page explains what the pieces are and how they fit together.

## At a glance

| Layer | What we use |
|---|---|
| Language | TypeScript (strict), ES modules |
| Platform | Reddit **Devvit Web** (`@devvit/web`, `@devvit/start`, `devvit` CLI, ^0.15.6) |
| Client | Vite 8 · **three.js** ^0.187 · plain DOM for the UI (no framework) |
| Server | **Hono** ^4 on `@hono/node-server`, inside Devvit's server runtime |
| Storage | Devvit **Redis** (on Reddit) · in-memory fakes (local, tests) · `localStorage` (local play) |
| Fonts | `@fontsource/oswald`, `@fontsource/special-elite`, bundled |
| Sound | Web Audio: the machine's sounds synthesised at runtime; three background music tracks (`public/music/`, mono AAC, about 4.3 MB), decoded and looped in the game |
| Scripts | `tsx` for generators and the local server · `node:test` for server tests |

## How it fits together

```
Reddit post ──► splash.html  (inline feed card)
                   │ Play
                   ▼
                index.html   (full 3D game, webview)
                   │ fetch /api/*
                   ▼
        Devvit server: Hono app (src/server/index.ts)
           ├─ /api/*       game API (api.ts) ──► Redis
           └─ /internal/*  scheduler, install trigger, mod menus (internal.ts)
```

- On Reddit, `main.ts` gets today's mode, day, puzzle and progress from `/api/init`. The bundled intercepts are compiled out of the Reddit build.
- Locally, the game reads the bundled `puzzles.json` / `week.json` and saves to `localStorage`. With `npm run dev:api` running, Vite proxies `/api` to a stand-in server, so the game plays the way it does on Reddit.

## Code layout

### `src/shared`: used by both client and server

| File | What it is |
|---|---|
| `enigma.ts` | Enigma I: rotors I–V, reflector B, ring settings, double-step, plugboard. `noRightTurnover` models a machine that misses the middle rotor's kick (turnover puzzle). Also the crib rule (`cleanCribPositions`). |
| `puzzle.ts` | `Puzzle`, `Part2` and `Operator` types, stage kinds, epochs, day lookup (`puzzles[day]`, looping past the end). |
| `endings.ts` | Part 2's rules: which route a printed word took, its ending and line, the message key from the indicator, the ending split. |
| `progress.ts` | Streak, ranks, applying a day's result (first result counts), and the spoiler-free result summary. |
| `coded.ts` | Coded comments: enciphered on the day's key, word breaks kept, max 120 letters. |
| `api.ts` | Request and response types between the webview and the server. |
| `rng.ts` | Seeded RNG (`mulberry32`), and a seed from text (`seedOf`), for the generators and the visitor pick. |
| `creatures.ts` | Part 2's visitors: the creatures, their four mischiefs and who can do which, and `visitFor()`, the one a player meets on a day. Also each hand-made creature model's rig: its root bone, and which of its motions play the leap, the landing, idling, the walk, restlessness, sleep and the shrug. Read by the game and by `npm run creatures`. |

### `src/client`: the webview

| Path | What it is |
|---|---|
| `main.ts` | Boot: waits for the fonts, loads today's intercept from the server or the bundle, starts the game (or training, for a first-time player). Handles `?mode=`, `?day=` and `?tutorial`. |
| `game.ts` | The game flow and state machine: home → intro → stages → finale → result. Also hints, help, stars, mistakes and the result screen. |
| `scene/machine.ts` | The procedural Enigma I model: case, keys, lamps, rotors, plugboard, cables. |
| `scene/stage.ts` | Renderer, camera shots and flights, orbit, pointer picking. |
| `scene/creature.ts` | Part 2's visitor in 3D, a seagull, cat or pigeon: a rigged model (`public/creatures/<name>.glb`) played through its motions, or a bird's pair of still models (`<bird>-flying.glb` and `-perched.glb`) swapped as it lands and leaves. Loaded and readied off-screen (shadows included), and how it lands on the machine, fidgets, pecks, walks the keys, sleeps, carries off a key or a cable, and leaves. |
| `scene/textures.ts` | All textures drawn at runtime. Devvit blocks remote fetches, so nothing is loaded from outside. |
| `scene/tween.ts` | A small promise-based tween runner, so cinematics read top-down. |
| `ui/tape.ts` | The paper tape: the crib slide rule and the live decrypt. |
| `ui/menu.ts` | The Bombe menu (letter-loop) puzzle. |
| `ui/rotorpick.ts` | The turnover answer sheet (notch rule plus buttons I–V). |
| `ui/operator.ts` | Hands-on use of the machine: keys, thumbwheels, lamps, the slip. |
| `ui/coach.ts` | First-run coaching (a ghost fingertip with a caption). |
| `ui/guide.ts` | The tutorial's guide: a spotlight, a ghost finger and a few words with a letter-tile picture, up until the move is done. |
| `ui/part2.ts` | Part 2's slip: the indicator groups, the five letters, the printed word and the Print button. |
| `ui/ending.ts` | The ending: the clip (from `clips/`, if made) and then the card. The music fades out for the clip and the ending's track comes in after it. |
| `ui/creature.ts` | The tap area over part 2's visitor and its "Shoo!" tag with the fuse, and the order of a visit: landing, the fuse, shooed or too late, Print. `?creature=` and `?mischief=` choose one locally. |
| `storage.ts` / `settings.ts` | Saved progress (local or a server copy) and device settings (Expert, coaching seen, part 2 coaching seen, training done, training asked for, the device's player id for the visitor pick). |
| `net.ts` | Calls to `/api`. |
| `audio.ts` | Synthesised sound effects, and the music: `music(track)` fades over to the start, gameplay or ending track (or to none, under an ending's clip). One track is kept decoded at a time and loops at the points in `music.json` (written by `npm run music`), its join crossfaded in place. Sound starts with the first tap or key (`unlockOnGesture`), or at once where the browser allows it (`tryAutoplay`); a hidden page suspends it. |
| `track.ts` | Analytics event names. **Stub:** events are only logged in dev and not sent anywhere yet. |
| `splash.*` | The inline feed card. |

### `src/server`: the Devvit server

| File | What it is |
|---|---|
| `index.ts` | Entry: mounts `/api` and `/internal` on one Hono app. |
| `api.ts` | Game routes, written against a small `ApiEnv` interface (KV, user, post, comments, clock), so the same code runs on Reddit, in `dev-api.ts` and in tests. `DEFAULT_MODE = 'week'`. |
| `devvit-env.ts` | The real `ApiEnv`: Devvit context, Redis, Reddit API. Players' comments post only as the player (`runAs: 'USER'`) and throw if Reddit refuses; the one app comment per post is the pinned results comment (`runAs: 'APP'`, distinguished and stickied). |
| `daily.ts` | One post per day, with a Redis lock so the scheduler, the install trigger and a moderator can't double-post. |
| `internal.ts` | The daily scheduler, install trigger and moderator menu items. |

### API routes

| Route | Does |
|---|---|
| `GET /api/init` | Mode, day, puzzle, player name, progress, day stats, coded thread |
| (every route) | HTTP 425 with "This intercept isn't open yet…" when the post's day hasn't come, or before the run's first day; the feed card and the game show the message as it is |
| `POST /api/result` | Saves the day's result (first one counts) and updates the day's stats, including its ending |
| `POST /api/coded` | Posts a coded comment as the player, top-level on the post (players who broke the day only, 5 a day). Errors, and posts nothing, if Reddit won't post it as them |
| `POST /api/share/preview` | The result exactly as it would be posted, and the player's name, for the confirm step. Posts nothing |
| `POST /api/share` | With `{ confirm: true }` only: posts the result as the player, as a reply under the post's pinned results comment (made on first use if it isn't there). Once per day; a refused post doesn't count |
| `POST /internal/scheduler/daily-intercept` | Cron `0 0 * * *`: posts today's intercept |
| `POST /internal/triggers/on-app-install` | Posts today's intercept on install |
| `POST /internal/menu/post-create` | Moderator: post today's intercept |
| `POST /internal/menu/decode-comment` | Moderator: read a coded comment in the clear |

### Redis keys

| Key | Holds |
|---|---|
| `progress:{mode}:{userId}` | A player's `Progress` (JSON) |
| `stats:{mode}:{day}:breaks` / `:lost` | Day counters |
| `stats:{mode}:{day}:ending:{england|german|unhinged}` | How many players reached each ending (days with a part 2) |
| `post:{mode}:{day}` (+ `:lock`) | That day's post id |
| `coded:{mode}:{day}:{userId}` | Coded comments sent today |
| `shared:{mode}:{day}:{userId}` | Whether the result was posted |

## Builds

| | Config | Output |
|---|---|---|
| Local browser | `vite.config.ts` (relative base, `/api` proxied to port 5174) | dev server on 5173 / `dist/client` |
| Reddit app | `vite.devvit.config.ts` (`@devvit/start/vite` plugin) | `dist/client` (webview) + `dist/server/index.cjs` |

Everything in `public/` is copied into `dist/client` by both builds and ships inside the webview. That covers the ending clips in `public/clips/` and the creature models in `public/creatures/`. The models' pictures are decoded straight from the GLB's bytes, with no `blob:` URL, so a strict content policy can't strip them.

`devvit.json` declares the two webview entry points (`splash.html` inline in the feed, `index.html` for the game), the server bundle, permissions (Redis; Reddit API with scope `user` to comment as the player), the moderator menu items, the install trigger and the daily cron. The dev subreddit is `enigma_codebreake_dev`.

## Tooling notes

- `scripts/devvit.mjs` runs the Devvit CLI with its login token on `D:\Claude\Devvit\.devvit` instead of the C: profile. Set `DEVVIT_ROOT_DIR` to keep it elsewhere.
- `scripts/dev-api.ts` is the local stand-in server: real API routes on in-memory storage, a fake player `u/local_tester`, and a fake thread with two coded comments. `DEV_DAY=3` plays day 3; `DEV_REFUSE_USER=1` makes Reddit refuse every post as the player, to see the error. It reads the puzzles once at start, so restart it after regenerating.
- `scripts/creatures.ts` (`npm run creatures`, or `npm run creatures -- cat` for one) readies the hand-made exports in `content/creatures/<name>/` into `public/creatures/`, through `scripts/glb.ts`. A rigged one (`<name>.glb`) keeps only the motions named in `src/shared/creatures.ts`, with the root bone's travel pinned (the game moves the creature itself) and tracks that never move dropped. A bird's still pair (`<name>-flying.glb` and `-perched.glb`) has no motions to trim. Every copy has its mesh stored compactly and its pictures re-encoded as 512 px JPEGs. That last step uses Windows PowerShell, so the script runs on Windows.
- `scripts/music.ts` (`npm run music`) readies the three tracks in `content/music/` (MP3s from the Gemini app, not committed) into `public/music/`. It trims the quiet lead-in and the fade at the end, and finds a loop: two moments that sound alike in harmony, tone colour and level, lined up to the sample. It writes the loop points to `src/client/music.json`, evens out the loudness to −18 LUFS and encodes 80 kbps mono AAC. It also writes each loop's join to `.cache/music/` to listen to. Needs ffmpeg.
- Three's shader error checks are on only in dev (`stage.ts`). In a build they'd stall a frame the first time each new shader is used.
- On Windows, Vite's watcher can miss a file that was replaced whole (the generators do this). Restart the dev server if the page runs stale code.

## Tests and checks

| Command | Checks |
|---|---|
| `npm run typecheck` | Client and server types (two tsconfigs) |
| `npm run test:enigma` | The machine against textbook vectors |
| `npm run test:endings` | Every week day's part 2 against the real machine: each route prints its word, near misses print gibberish |
| `npm run test:server` | API routes against in-memory Redis and a fake thread, including the ending counters |
| `npm run week:check` | The weekly content files: lengths, cribs, stages, words, lines |

## Known gaps

- **Analytics aren't wired:** `track()` is a stub (`TODO(devvit): POST /api/journey`).
- **Results are trust-based:** `/api/init` sends the whole puzzle, including the plaintext and key, (and part 2's three words), so a determined player can read the answer and post any time. That's fine for streaks, but it matters before adding a leaderboard.

## Weekly pipeline

The [weekly pipeline](weekly-pipeline.md) runs on a dev's PC every 7 days, never inside the Reddit app: the week is written in Claude with the `/write-week` skill (`.claude/skills/write-week/`, helped by `week-brief.ts`), then `week-check.ts`, `generate-week.ts` with `endings.ts`, `week-stills.ts` (fal.ai), `week-sheet.ts`, `week-publish.ts` (ffmpeg), `week-storage.ts` (the size budget for `public/clips/`), and `week-prep.ts` for steps 2–5. Shared helpers: `week-content.ts` (the week files) and `clips.ts` (the style kit and the finish every clip gets). The keys live in the dev's local `.env`; the app only ships the finished `week.json` and clips.
