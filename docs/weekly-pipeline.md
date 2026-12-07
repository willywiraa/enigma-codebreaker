# Weekly pipeline

Every 7 days a dev (Willy or Felix) prepares the next week on their own PC: the puzzles, three endings for each day, and a still image and prompt for each ending's video. **Every ending gets its own new video every day, and no clip is ever reused:** 21 a week. The videos are made by hand in Google Flow, never with fal.ai. Reddit never runs out of intercepts, and each week tells a new story.

**Nothing in this pipeline runs inside the Reddit app.** Claude, fal.ai and Flow are only used on the dev's side; the one key (fal.ai's) stays in the dev's local `.env`. The app only ships the finished week (`src/shared/week.json`) and the finished clips (`public/clips/`).

## The commands

```
/write-week                         # in Claude: step 1, then it runs week:prep
npm run week:prep                   # steps 2–5
                                    # step 6: make the 21 clips in Flow from the shot sheet
npm run week:publish -- --week N    # step 7: finish the clips, update week.json, keep the clips in budget
npm run week:storage                # any time: what each week's clips take
npm run upload                      # a new private version of the app
node scripts/devvit.mjs install <subreddit>   # on each subreddit that runs the game: takes the week live there
```

**Don't publish the app (`devvit publish`) for now.** It's entered in Reddit's hackathon, and Reddit asks entrants to keep apps unpublished until the hackathon is over. Uploaded apps stay private and can be installed on subreddits under 200 members, which is what the hackathon needs. An upload doesn't update a subreddit by itself (only the playtest subreddit follows saves), so install the new version on each subreddit after every upload.

The week is written in Claude (the desktop app or Claude Code, on your existing plan), so there is no API key for the writing. The only key is `FAL_KEY` for the stills, in `.env` at the repo root (gitignored) or as a user environment variable (`FAL_KEY` or `FAL_API_KEY`). Without it, `week:prep` skips the stills.

## What a week contains

- **7 days.** Each has an operator, the part 1 message and crib, the day's stages, part 2 with its three words, and the ending lines. They live in `content/weeks/week-NN.json`; [content.md](content.md#hidden-endings) lists what a day needs.
- **21 new videos:** three a day, one for each ending (England, German, unhinged), 6–8 seconds each. Each shows that day's story, and none is ever played on another day.
- **A story that continues.** Each week picks up where the last one ended (the week file's `plot`).

Week N holds days 7(N−1) to 7N−1, counted from the week epoch (Sunday 6 Dec 2026, 00:00 UTC, which is 07:00 in Bangkok). So weeks start on **Sundays**. Week 2 starts Sunday 13 Dec, week 3 Sunday 20 Dec. (The first run started Thursday 26 Nov; it was restarted from week 1 on 6 Dec. See [Restarting the run](content.md#restarting-the-run).)

## The steps

| Step | Command | Done by | Output |
|---|---|---|---|
| 1. Write the week | `/write-week` in Claude | Claude, in a chat with the dev, from `npm run week:brief`, `content/story-guide.md` and last week's file | `content/weeks/week-NN.json`, read and OK'd by the dev |
| 2. Check the writing | `npm run week:check` | Script | Letters only, lengths, crib rules, stage order, no repeated words in 8 weeks, three scenes a day with no shot ever repeated, and a fit score for each day's three words (words that hide together too rarely would stall the build). Claude fixes what it lists. |
| 3. Build the puzzles | `npm run week:new` | Our generator, with the endings search | The new or edited days in `week.json`, 15–30 minutes a week. A day that can't fit gives up after 40 minutes and names its words; built days are kept (`.cache/week/`), so the next run only builds the rest. |
| 4. Still images | `npm run week:stills -- --week N` | fal.ai, with the [style kit](#the-style-kit) | 21 stills: `content/weeks/week-NN/stills/dayD-england.png`, `-german.png` and `-unhinged.png` |
| 5. Shot sheet | `npm run week:sheet -- --week N` | Script | `content/weeks/week-NN/shot-sheet.html`: each clip's still, the card it leads into, its Flow prompt and file name |
| 6. Videos | by hand | Willy or Felix, in Google Flow | 21 clips saved in `content/weeks/week-NN/clips/` as `dayD-<ending>.mp4` |
| 7. Check and publish | `npm run week:publish -- --week N`, then `npm run upload` and `devvit install` | Willy or Felix | Every clip gets the [same finish](#the-same-finish-on-every-clip), `week.json` gets the clips, the oldest weeks' clips retire if the [budget](#keeping-the-app-small) is full, the script prints the week's lines to read, and the install takes it live |

`/write-week` (a project skill in `.claude/skills/write-week/`) walks Claude through step 1 and then runs `npm run week:prep`, which does steps 2–5. You can also write the week file by hand and run `npm run week:prep` yourself.

**When:** a week starts on Sunday 00:00 UTC. 21 clips don't fit in one weekend, because Flow's daily credits don't roll over (see [Flow credits](#flow-credits)), so the clips are made through the week before:

- **Sunday:** write week N+1 and run `week:prep` (stills and shot sheet), while week N goes live.
- **Sunday to Friday:** make about three or four clips a day in Flow, across both accounts.
- **Saturday:** `week:publish`, then `npm run upload` and install it, so week N+1 is live on Sunday.

Without every clip the week still plays: the publish step with `--allow-missing` ships it, and an ending without a clip shows **its still** instead (a small JPEG made from `stills/`, with the clip's frame and grade), the camera slowly closing in for 5 seconds before the card. Publish again as clips come in: each finished clip replaces its still. Clips already finished are left as they are, since a new encode changes every byte and bloats the repo; to replace one, save the remade clip over the old one in `clips/` (it's newer, so it's finished again), or add `--refinish` after a change to the finish. The .jpg beside each clip is also that ending's picture on the Reddit feed card, which shows the day's three endings side by side: the still, or once the clip is made, a small frame from it 3 seconds in, the middle of the build beat (about 30 KB, `posterFrom` in `scripts/clips.ts`). The stills take about 1.3 MB a week.

### Rules for the writing step

They're in `content/story-guide.md` (what Claude reads before writing) and checked by `scripts/week-check.ts`:

- **The AI writes; the code ciphers.** The model never encrypts anything. The generator does the encryption and checks fairness.
- **Messages and cribs follow the week rules** in [content.md](content.md#what-makes-a-puzzle-fair): 37–39 letters, an 18–20-letter crib, 2–3 missing cables with the cryptogram.
- **Every day starts with the crib hunt.** Any mix of menu loop, turnover and cables can follow, in Bletchley's order. Turnover (the Rotor stage) is switched off for now, so leave it out: `week:check` refuses it.
- **The three words are five letters each.** The true word is the real target, the decoy a believable wrong one, and the unhinged word absurd. No word repeats within 8 weeks.
- **The three words must hide easily in one cipher:** no repeated letters within a word, and no letter in the same place in two of the day's words. In week 2, BARRA / LEWIS / SEALS (both ending in S) never built; MINCH / SLEAT / SQUID built easily.
- **Each day has three scenes** (`part2.scenes`), one per ending. England shows the England line happening. German shows the Germans getting away with it; that one clip plays after the decoy, gibberish and lost cards alike, so it must fit all three. Unhinged shows the absurd word.
- **A shot prompt describes only the subject**, for the still. The look comes from the style kit. No shot may repeat any earlier one.
- **Each clip gets a detailed Flow prompt:** its own camera move with energy (never a static camera or a lone slow pan), then three beats timed across the 8 seconds: the start from the still, a build where something big happens, and a payoff that lands the ending's card. The beats name physical detail the video model can animate (spray, wakes, smoke, searchlights). A sound line says what's heard, in order with the beats (Veo makes the sound with the picture). The sheet adds the style kit's closing lines: `video.soundRule` (only the scene's own sounds, no score, no voices, since Veo's voices come out as garbled half-words) and `video.hold`, which holds the poster look through the motion and keeps out text.
- **A new operator needs a habit** that gives away their crib, written as one short line.

## The look

Every clip is new art, but every clip should look like part of one set. The style kit fixes everything that makes the art, once, and every still starts from it.

### Ending videos

Each ending plays in three beats. The tape prints the word in the game, then the video plays, then a card shows the ending line. See [gameplay.md](gameplay.md#how-the-ending-plays).

**No text inside the videos.** Video models garble letters, and the word and the line must be exact, so the game draws all text itself.

### Three new clips a day

| Ending | Clips | Mood | Example (week 2, day 1) |
|---|---|---|---|
| England | New every day | Calm, a win | A destroyer meets the courier boat and takes the satchel |
| German | New every day | Loss | The courier hands the satchel over inside a U-boat base |
| Unhinged | New every day | Absurd | The courier boat arrives packed with ducks |

- **Never reused.** Each clip shows its own day's story and plays only on that day (`public/clips/week-NN/dayD-<ending>.mp4`). `week:check` stops any shot that repeats an earlier one.
- **The target's name is on the game's card, not in the video,** so the clip stays free of text.
- **An ending counts as made** once its finished clip is in `public/clips/`. Until then, that ending shows its still (`dayD-<ending>.jpg` beside where the clip will go), or its card alone if it has no still either.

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
| **Finish settings** | `style.json` → `finish`, plus `finish.cube` | The colour grade (a LUT), frame, crop and encode given to every clip. Grain and the vignette are drawn by the game over the clip. |

The recurring characters are a Wren at Bletchley, an RAF controller, a German commander, the radio operators and the cook.

### Style rules

- **A flat, limited-palette look**, such as 1940s wartime posters: bold shapes, 5–8 colours, paper texture.
- **Faces stay small, in silhouette or seen from behind.**
- **No photorealism.**
- **One frame shape for everything:** 720 × 1280 (9:16), to fit a phone.
- **German uniforms and flags stay generic, with no swastikas.**

### The same finish on every clip

`scripts/clips.ts` (`finishClip`) runs ffmpeg on every clip at publish: scale and crop to 720 × 1280, the colour grade once `finish.cube` exists, at most 8 seconds, H.264 with fast start, and Veo's sound kept (`finish.audio`): evened out to one loudness (−18 LUFS) so every clip plays at the same level beside the game's own sounds, with a short fade at the end so the cut never clicks, as 96 kbps AAC. A clip with no sound finishes without a sound track. The game plays a clip's sound when the player's sound is on. Without ffmpeg installed (`winget install ffmpeg`), clips are copied as they are, with a warning.

### Keeping the app small

Every clip ships inside the app, and every new version carries all of `public/clips/`. Devvit allows about 1 GB for the whole app, and 21 clips a week would pass it within months. Three things keep it small:

- **A lean encode** (`style.json` → `finish`): x264 tuned for flat art (`tune: animation`, `crf: 28`) with a bitrate ceiling (`maxKbps: 1000`), so no 8-second clip passes about 1 MB of picture, however busy, plus about 0.1 MB of sound.
- **Grain and the vignette are drawn by the game**, over the clip (`src/client/style.css`, `.ending .film`). Grain baked into a video is random on every frame and costs more bytes than the picture: in a test it made each clip a quarter to a third bigger.
- **A budget for `public/clips/`**: `CLIPS_BUDGET_MB` in `scripts/clips.ts`, 300 MB. When a publish takes it past that, the oldest weeks' clips retire: their `week-NN/` folder is deleted and their days lose `clips`, so those old posts show the ending cards alone. The live week, the week before it and the week being published never retire. `npm run week:storage` shows what each week takes; `-- --retire` retires without publishing. A retired clip is still in git history and in the raw downloads.

Measured on stand-ins (week 2 stills with a slow camera move, 8 seconds): about 0.2 MB a clip, and 0.5 MB for a deliberately noisy one. Real Flow clips move more and will be bigger, but the ceiling holds each to about 1.1 MB with its sound. So a week is at most about 23 MB, and the 300 MB budget keeps at least the last 13 weeks, likely a year or more.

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

For each of the 21 clips on the shot sheet (about three or four a day, since Flow's daily credits don't roll over):

1. **Check the still** against the golden images. If it doesn't look like part of the same set, regenerate it first: `npm run week:stills -- --week N --day D --ending german --force --seed 1` (leave out `--ending` to redo all three of the day's stills). A still costs seconds; a bad clip costs Flow credits. Then check that the clip's prompt fits the still: the still is the first frame, and the image model often changes the scene (a whole U-boat where the shot asked for a periscope). Fit the scene's `camera`, `beats` and `sound` to what the picture shows, and run `week:sheet` again.
2. **Start the video from the still,** never from text alone (Frames to Video, the still as the first frame, portrait 9:16). The still carries the style.
3. **Paste the clip's whole Flow prompt** from the sheet (its Copy button), as it is: the camera move, the three timed beats (0–2 s, 2–5 s, 5–8 s), the sound line and the closing lines that hold the poster look. Big motion tends to drift towards a glossy 3D look, so the closing lines restate the flat look in a few words; they don't describe a new style.
4. **Use Veo 3.1 Lite every time, one video per request.** Lite costs 10 credits for up to 8 seconds at 720p. Veo 3.1 Fast and Quality retire on 5 December 2026.
5. **Generate, and redo the clip if it has glitches:** extra fingers, melting planes, text, the wrong flag.
6. **Download the best take** and save it under the name on the shot sheet, e.g. `content/weeks/week-02/clips/day3-unhinged.mp4`.

### Before the first week

Build the style kit once, in the order in `content/style-kit/README.md`. After that, each week's work is the 21 clips.

## Cost (checked 2026-12-01)

Felix and Willy both have Google AI Plus, so the videos cost no extra money as long as they fit in Flow's credits.

| Item | Per week | How it adds up |
|---|---|---|
| Flow videos | $0 | 21 clips × about 3 takes × 10 credits (Veo 3.1 Lite) = about 630 credits |
| fal.ai stills | about $1–3 | About 30–45 images (21 stills, most right first time, some redone 2–4 times) at $0.02–0.075 per image of about 1 megapixel |
| Claude writing | $0 | Written in Claude on the existing plan |
| **Total** | **about $1–3** | About $5–12 a month |

**One-time, before the first week:** about $20–35 on fal.ai. That covers a few hundred images to find the golden set, 2–3 LoRA training runs at about $4–5 each, the character sheets and the place plates.

**Time:** making the clips by hand takes a little time most days: about three or four clips a day, six days a week.

### Flow credits

From Google's Flow help page:

- Each Google AI Plus account gets **50 credits a day** plus **200 a month**. Neither rolls over.
- Veo 3.1 Lite costs 10 credits per clip (up to 8 seconds, 720p).
- A request that makes 2 videos costs 2 generations, so set it to one video.

Two accounts give 100 credits a day (10 Lite takes), plus 400 a month between them. A week needs about 630 credits (63 takes), so **it only fits if both accounts spend their daily credits on six or seven days of every week.** A day missed is lost, because daily credits don't roll over. Fewer redos make it easier: at 2 takes a clip a week is 420 credits, about four days. If it doesn't fit, the options are a third account, a bigger Google plan, or publishing with `--allow-missing` so a few endings show their still instead.

Prices and credit rules change, so recheck them before relying on these numbers.

## How the open problems were settled

1. **Playing video in the Reddit game.** Clips ship inside the app: anything in `public/` is copied into the webview build (`dist/client`) by both the local and the Devvit builds, and the webview plays it from its own origin. The Devvit CLI (0.15.6) uploads webview files of any type and, on its side, checks only a 1 GB total (its 20 MB per-file limit applies to the separate media assets folder, not the webview). Reddit's servers may enforce more, which only a real upload with a clip shows. Each finished clip is at most about 1.1 MB, and publishing keeps `public/clips/` under a 300 MB budget by retiring the oldest weeks' clips ([Keeping the app small](#keeping-the-app-small)). **Still to test on a phone:** that the Reddit app's webview autoplays the bundled clip (it starts muted if sound is refused).
2. **Delivering a new week every week.** A new app version each week. `week.json` now holds every week in order and a day is looked up by its own index (`puzzleForDay`), so old posts keep their own day and a new week simply appends. Past the last built day it loops from the start, so a missed week still plays.
3. **Approval.** The publish step prints every line of the week; the dev reads it before `npm run upload`. Clips are checked as they're made.
4. **Spoilers.** `/api/init` sends the whole puzzle, now including the three words. Still to fix before a leaderboard ([Known gaps](tech-stacks.md#known-gaps)).
