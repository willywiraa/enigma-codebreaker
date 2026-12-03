# Weekly pipeline

Every 7 days a dev (Willy or Felix) prepares the next week on their own PC: the puzzles, three endings for each day, and a still image and prompt for each day's unhinged video. The England and German endings reuse clips from a [library](#clip-library) made once. The new videos are made by hand in Google Flow. Reddit never runs out of intercepts, and each week tells a new story.

**Nothing in this pipeline runs inside the Reddit app.** Claude, fal.ai and Flow are only used on the dev's side; the one key (fal.ai's) stays in the dev's local `.env`. The app only ships the finished week (`src/shared/week.json`) and the finished clips (`public/clips/`).

## The commands

```
/write-week                         # in Claude: step 1, then it runs week:prep
npm run week:prep                   # steps 2–5
                                    # step 6: make the 7 clips in Flow from the shot sheet
npm run week:publish -- --week N    # step 7: finish the clips, pick the library clips, update week.json
npm run upload                      # the new version takes the week live (then publish as usual)
```

The week is written in Claude (the desktop app or Claude Code, on your existing plan), so there is no API key for the writing. The only key is `FAL_KEY` for the stills, in `.env` at the repo root (gitignored) or as a user environment variable (`FAL_KEY` or `FAL_API_KEY`). Without it, `week:prep` skips the stills.

## What a week contains

- **7 days.** Each has an operator, the part 1 message and crib, the day's stages, part 2 with its three words, and the ending lines. They live in `content/weeks/week-NN.json`; [content.md](content.md#hidden-endings) lists what a day needs.
- **7 new videos:** one unhinged clip a day, 6–8 seconds each.
- **The England and German endings** play clips from the library.
- **A story that continues.** Each week picks up where the last one ended (the week file's `plot`).

Week N holds days 7(N−1) to 7N−1, counted from the week epoch (Thursday 26 Nov 2026, 00:00 UTC). So weeks start on **Thursdays**. Week 2 starts Thursday 3 Dec.

## The steps

| Step | Command | Done by | Output |
|---|---|---|---|
| 1. Write the week | `/write-week` in Claude | Claude, in a chat with the dev, from `npm run week:brief`, `content/story-guide.md` and last week's file | `content/weeks/week-NN.json`, read and OK'd by the dev |
| 2. Check the writing | `npm run week:check` | Script | Letters only, lengths, crib rules, stage order, no repeated words in 8 weeks, and a fit score for each day's three words (words that hide together too rarely would stall the build). Claude fixes what it lists. |
| 3. Build the puzzles | `npm run week:new` | Our generator, with the endings search | The new or edited days in `week.json`, 15–30 minutes a week. A day that can't fit gives up after 40 minutes and names its words; built days are kept (`.cache/week/`), so the next run only builds the rest. |
| 4. Still images | `npm run week:stills -- --week N` | fal.ai, with the [style kit](#the-style-kit) | `content/weeks/week-NN/stills/dayD-unhinged.png` |
| 5. Shot sheet | `npm run week:sheet -- --week N` | Script | `content/weeks/week-NN/shot-sheet.html`: each new clip's still, Flow prompt and file name, and the library clips each day plays |
| 6. Videos | by hand | Willy or Felix, in Google Flow | 7 clips saved in `content/weeks/week-NN/clips/` |
| 7. Check and publish | `npm run week:publish -- --week N`, then `npm run upload` | Willy or Felix | Every clip gets the [same finish](#the-same-finish-on-every-clip), `week.json` gets the clips, the script prints the week's lines to read, and the upload takes it live |

`/write-week` (a project skill in `.claude/skills/write-week/`) walks Claude through step 1 and then runs `npm run week:prep`, which does steps 2–5. You can also write the week file by hand and run `npm run week:prep` yourself.

**When:** a week starts on Thursday 00:00 UTC, so run `week:prep` by the weekend before, make the clips over the weekend, and publish by Wednesday. Without new clips the week still plays: the publish step with `--allow-missing` ships it, and a day without a clip shows the ending card on its own.

### Rules for the writing step

They're in `content/story-guide.md` (what Claude reads before writing) and checked by `scripts/week-check.ts`:

- **The AI writes; the code ciphers.** The model never encrypts anything. The generator does the encryption and checks fairness.
- **Messages and cribs follow the week rules** in [content.md](content.md#what-makes-a-puzzle-fair): 37–39 letters, an 18–20-letter crib, 2–3 missing cables with the cryptogram.
- **Every day starts with the crib hunt.** Any mix of menu loop, turnover and cables can follow, in Bletchley's order.
- **The three words are five letters each.** The true word is the real target, the decoy a believable wrong one, and the unhinged word absurd. No word repeats within 8 weeks.
- **The three words must hide easily in one cipher:** no repeated letters within a word, and no letter in the same place in two of the day's words. In week 2, BARRA / LEWIS / SEALS (both ending in S) never built; MINCH / SLEAT / SQUID built easily.
- **Each day names the setting** of its target and its decoy (coast, city or sea), so the publish step can pick matching library clips.
- **The unhinged shot prompt describes only the subject**, and a separate motion line says what moves in the clip. The look comes from the style kit.
- **A new operator needs a habit** that gives away their crib, written as one short line.

## The look

The goal is one look every day, not new art each time. Two things make that possible: generate as little new art as possible, and fix everything that makes the art once.

### Ending videos

Each ending plays in three beats. The tape prints the word in the game, then the video plays, then a card shows the ending line. See [gameplay.md](gameplay.md#how-the-ending-plays).

**No text inside the videos.** Video models garble letters, and the word and the line must be exact, so the game draws all text itself.

### Clip library

Most of the art is made once, so it can't drift from day to day. The 12 planned clips are listed in `content/library.json`.

| Ending | Clips | Mood | Example shots |
|---|---|---|---|
| England | Library, 6 | Calm, a win | Guns on the white cliffs at dusk; fighters scrambling; bombers turning back over the sea |
| German | Library, 6 | Loss | Smoke over a harbour; fighters circling an empty sky; a burning dockside |
| Unhinged | New every day | Absurd | Planes swerving through one enormous flock of geese |

- **The target's name is on the game's card, not in the video.** So one clip of guns on the cliffs works for Dover, Malta or Brest.
- **Library clips are sorted by setting:** coast, city, sea. The publish step picks an England clip and a German clip that match the day's settings, never the same clip two days running (`scripts/library.ts`).
- **A library clip counts as made** once its finished file is in `public/clips/library/`. Until then, those endings show the card alone.
- **Grow the library when it feels repetitive.** Add an entry to `content/library.json` and make it the same way.

### The style kit

It's made once, kept in `content/style-kit/` and never changed. Every image starts from it. Its README lists the order to build it in.

| Piece | Where | What it fixes |
|---|---|---|
| **One image model, pinned settings** | `style.json` → `image` (`fal-ai/flux-lora`) | Switching models changes the art more than anything else. |
| **Style prefix and negative prompt** | `style.json` → `image.prefix` / `negative` | Pasted before every subject. FLUX takes no negative prompt, so `negativeField` is empty unless the model changes. Describe the look in positive words only: FLUX ignores "no flags" or "no signature" and often draws them. |
| **Overscan** | `style.json` → `image.overscan` | Each still is made a little larger than the frame and trimmed to 720 × 1280, which cuts the paper border and the scribbled signatures FLUX puts in poster corners. |
| **A trained style (LoRA) on fal.ai** | `style.json` → `image.lora.path` | Trained on 20–30 images that match each other. |
| **Character sheets** | `characters/` | Each recurring character from the front, side and back. |
| **Place plates** | `places/` | Dover's cliffs, Hut 6, the Channel, a harbour, a U-boat pen. |
| **Palette** | `style.json` → `palette` | 7 colours, taken from the game itself. |
| **Golden images** | `golden/` | 6–10 images that define the look. Everything new is checked against them. |
| **Finish settings** | `style.json` → `finish`, plus `finish.cube` | The colour grade (a LUT), grain, frame and crop given to every clip. |

The recurring characters are a Wren at Bletchley, an RAF controller, a German commander, the radio operators and the cook.

### Style rules

- **A flat, limited-palette look**, such as 1940s wartime posters: bold shapes, 5–8 colours, paper texture.
- **Faces stay small, in silhouette or seen from behind.**
- **No photorealism.**
- **One frame shape for everything:** 720 × 1280 (9:16), to fit a phone.
- **German uniforms and flags stay generic, with no swastikas.**

### The same finish on every clip

`scripts/library.ts` (`finishClip`) runs ffmpeg on every clip: scale and crop to 720 × 1280, the colour grade once `finish.cube` exists, grain, a vignette, H.264 with fast start, and no sound (`finish.audio`). Library clips get it once (`npm run week:publish -- --library`), each new clip at publish. Without ffmpeg installed (`winget install ffmpeg`), clips are copied as they are, with a warning.

## Tools

| Job | Tool | Runs on |
|---|---|---|
| Writing | Claude, with the `/write-week` skill (no API key) | Claude, with the dev |
| Puzzles | `scripts/generate-week.ts` with the endings search (`scripts/endings.ts`) | The dev's PC |
| Stills | fal.ai: `fal-ai/flux-lora` with the trained style | The dev's PC |
| Video | Google Flow, by hand | Flow |
| Finish | ffmpeg | The dev's PC |
| Delivery | A new app version (`npm run upload`) | Reddit |

### Making the videos in Flow

For each of the 7 clips on the shot sheet:

1. **Check the still** against the golden images. If it doesn't look like part of the same set, regenerate it first: `npm run week:stills -- --week N --day D --force --seed 1`. A still costs seconds; a bad clip costs Flow credits.
2. **Start the video from the still,** never from text alone. The still carries the style.
3. **Paste the clip's Flow prompt** from the sheet. It's the camera move plus the motion line. Describing the style again makes the video model reinterpret it.
4. **Use Veo 3.1 Lite every time, one video per request.** Lite costs 10 credits for up to 8 seconds at 720p. Veo 3.1 Fast and Quality retire on 5 December 2026.
5. **Generate, and redo the clip if it has glitches:** extra fingers, melting planes, text, the wrong flag.
6. **Download the best take** and save it under the name on the shot sheet, e.g. `content/weeks/week-02/clips/day3-unhinged.mp4`.

### Before the first week

Build the style kit and the library once, in the order in `content/style-kit/README.md`. The library's stills come from `npm run week:stills -- --library`; save each Flow download as `content/library/raw/<id>.mp4`, then run `npm run week:publish -- --library`. After that, each week's work is mostly the 7 unhinged clips.

## Cost (checked 2026-12-01)

Felix and Willy both have Google AI Plus, so the videos cost no extra money as long as they fit in Flow's credits.

| Item | Per week | How it adds up |
|---|---|---|
| Flow videos | $0 | 7 clips × about 3 takes × 10 credits (Veo 3.1 Lite) = about 210 credits |
| fal.ai stills | about $1–2 | About 30 images (7 stills, about 4 tries each) at $0.02–0.075 per image of about 1 megapixel |
| Claude writing | $0 | Written in Claude on the existing plan |
| **Total** | **about $1–2** | About $5–10 a month |

**One-time, before the first week:** about $20–35 on fal.ai. That covers a few hundred images to find the golden set, 2–3 LoRA training runs at about $4–5 each, the character sheets, the place plates and the library stills. The 12 library clips take about 360 Flow credits, spread over a few days.

**Time:** making the clips by hand takes part of every weekend.

### Flow credits

From Google's Flow help page:

- Each Google AI Plus account gets **50 credits a day** plus **200 a month**. Neither rolls over.
- Veo 3.1 Lite costs 10 credits per clip (up to 8 seconds, 720p).
- A request that makes 2 videos costs 2 generations, so set it to one video.

Two accounts give 100 credits a day, which is 10 Lite clips a day. A week's 21 takes fit in two days of daily credits, for example Saturday and Sunday.

Prices and credit rules change, so recheck them before relying on these numbers.

## How the open problems were settled

1. **Playing video in the Reddit game.** Clips ship inside the app: anything in `public/` is copied into the webview build (`dist/client`) by both the local and the Devvit builds, and the webview plays it from its own origin. The Devvit CLI (0.15.6) uploads webview files of any type and, on its side, checks only a 1 GB total (its 20 MB per-file limit applies to the separate media assets folder, not the webview). Reddit's servers may enforce more, which only a real upload with a clip shows. At about 1–3 MB per finished clip, a year of weekly clips plus the library is roughly 0.5–1 GB, so **old weeks' unhinged clips should be pruned** after a few months (the card still plays without them). **Still to test on a phone:** that the Reddit app's webview autoplays the bundled clip (it starts muted if sound is refused).
2. **Delivering a new week every week.** A new app version each week. `week.json` now holds every week in order and a day is looked up by its own index (`puzzleForDay`), so old posts keep their own day and a new week simply appends. Past the last built day it loops from the start, so a missed week still plays.
3. **Approval.** The publish step prints every line of the week; the dev reads it before `npm run upload`. Clips are checked as they're made.
4. **Spoilers.** `/api/init` sends the whole puzzle, now including the three words. Still to fix before a leaderboard ([Known gaps](tech-stacks.md#known-gaps)).
