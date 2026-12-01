# Weekly pipeline (planned, not built)

Every week a job prepares the next 7 days: the puzzles, three endings for each day, and a still image and prompt for each day's unhinged video. The England and German endings reuse clips from a [library](#clip-library) made once. Willy or Felix make the new videos by hand in Google Flow. Reddit never runs out of intercepts, and each week tells a new story.

None of this is built. Solve the [open problems](#open-problems) first, especially playing video inside the Reddit game.

## What a week contains

- **7 days.** Each has an operator, the part 1 message and crib, the day's stages, part 2 with its three words, and the ending lines. [content.md](content.md#planned-hidden-endings) lists what a day needs.
- **7 new videos:** one unhinged clip a day, 6–8 seconds each. That's about a minute of new video a week.
- **The England and German endings** play clips from the library.
- **A story that continues.** Each week picks up where the last one ended.

## The steps

| Step | Done by | Output |
|---|---|---|
| 1. Write the week | An AI (e.g. Claude), given the story guide and last week's plot | 7 days of messages, cribs, stages, the 3 words, ending lines, each target's setting, and the unhinged shot prompts |
| 2. Check the writing | Script | Letters only, lengths, crib rules, no repeated words |
| 3. Build the puzzles | Our generators plus the endings search | The week's puzzles, keys and part 2. Anything that doesn't fit goes back to step 1 with the reason. |
| 4. Still images | fal.ai, with the [style kit](#the-style-kit) | 7 images, one first frame for each unhinged clip |
| 5. Shot sheet | Script | One page: each new clip's still, prompt and file name, and the library clips each day plays |
| 6. Videos | Willy or Felix, **by hand in Google Flow** | Each still checked against the golden images, then 7 clips |
| 7. Check and publish | Willy or Felix, then a script | Read the week's lines and drop in the clips. The script gives each new clip the [same finish](#the-same-finish-on-every-clip), and the week goes live. |

Steps 1–5 run on their own. Steps 6 and 7 are done by a person.

**When:** the plan is Sunday. Running steps 1–5 on Friday instead leaves the weekend to make the videos before Monday 00:00 UTC.

### Rules for the writing step

- **The AI writes; the code ciphers.** Language models can't run Enigma reliably, so the AI never encrypts anything. The generators do the encryption and check fairness, as they do now.
- **Messages and cribs follow the week rules** in [content.md](content.md#what-makes-a-puzzle-fair): 37–39 letters, a 19–20-letter crib, at most 3 missing cables.
- **Every day starts with the crib hunt.** Any mix of menu loop, turnover and cables can follow, in Bletchley's order.
- **The three words are five letters each.** The true word is the real target, the decoy a believable wrong one, and the unhinged word absurd. No word repeats within 8 weeks.
- **Each day names the setting** of its target and its decoy (coast, city or sea), so the script can pick matching library clips.
- **The unhinged shot prompt describes only the subject,** for example "RAF and Luftwaffe planes swerving through an enormous flock of geese". The look comes from the style kit.
- **A new operator needs a habit** that gives away their crib, written as one short line.

## The look

The goal is one look every day, not new art each time. Two things make that possible: generate as little new art as possible, and fix everything that makes the art once.

### Ending videos

Each ending plays in three beats. The tape prints the word in the game, then the video plays, then a card shows the ending line. See [gameplay.md](gameplay.md#how-the-ending-plays).

**No text inside the videos.** Video models garble letters, and the word and the line must be exact, so the game draws all text itself.

### Clip library

Most of the art is made once, so it can't drift from day to day.

| Ending | Clips | Mood | Example shots |
|---|---|---|---|
| England | Library, about 6 | Calm, a win | Guns on the white cliffs at dusk; fighters scrambling; bombers turning back over the sea |
| German | Library, about 6 | Loss | Smoke over a harbour; fighters circling an empty sky; a burning dockside |
| Unhinged | New every day | Absurd | Planes swerving through one enormous flock of geese |

- **The target's name is on the game's card, not in the video.** So one clip of guns on the cliffs works for Dover, Malta or Brest.
- **Library clips are sorted by setting:** coast, city, sea. Each day the script picks an England clip and a German clip that match the day's settings, never the same clip two days running.
- **Only the unhinged clip is new each day.** It's the one players remember, and it's different by design.
- **Grow the library when it feels repetitive.** New library clips are made with the same style kit and finish.

### The style kit

It's made once, kept in one folder and never changed. Every image starts from it.

| Piece | What it fixes |
|---|---|
| **One image model, pinned version, fixed settings** | Switching models changes the art more than anything else. |
| **Style prompt prefix and negative prompt** | Pasted at the start of every prompt. Only the subject changes. |
| **A trained style (LoRA) on fal.ai** | Trained on 20–30 images that match each other: generate a few hundred and hand-pick, or pay an artist for 15–20. |
| **Character sheets** | Each recurring character from the front, side and back, in the same outfit. They're used as reference images with an image-editing model on fal.ai that keeps a character from a reference. |
| **Place plates** | Dover's cliffs, Hut 6, the Channel, a harbour, a U-boat pen: the same backgrounds every time. |
| **Palette** | 6–8 colours, taken from the game itself. |
| **Golden images** | 6–10 images that define the look. Everything new is checked against them. |
| **Finish settings** | The colour grade (a LUT), grain, frame and crop given to every clip. |

The recurring characters are a Wren at Bletchley, an RAF controller, a German commander, the radio operators and the cook.

### Style rules

- **A flat, limited-palette look**, such as 1940s wartime posters: bold shapes, 5–8 colours, paper texture. It fits the game's typewriter tape and headings.
- **Faces stay small, in silhouette or seen from behind.** Faces are where AI art changes most from image to image.
- **No photorealism.** Every small change shows.
- **One frame shape for everything**, chosen to fit a phone.
- **German uniforms and flags stay generic, with no swastikas.** That's safer with both the image models and Reddit.

### The same finish on every clip

Every clip gets the same colour grade, film grain, frame and crop. Library clips get it once, when they're made; each new clip gets it at publish. Small drift disappears when everything shares one set of colours and one texture. A short ffmpeg command in the publish script can do it, or the game can draw the frame and grain over the video itself.

## Tools

| Job | Tool |
|---|---|
| Writing | Claude (or another language model) through its API |
| Puzzles | Our generators: `scripts/generate-week.ts` plus the endings search |
| Stills | fal.ai: an image model with the trained style, plus an image-editing model for the characters |
| Video | Google Flow, by hand |
| Finish | ffmpeg in the publish script |
| Runs on | Steps 1–5: a scheduled job on a PC or GitHub Actions that holds the API keys. Not on Reddit. |

### Making the videos in Flow

For each of the 7 clips on the shot sheet:

1. **Check the still** against the golden images. If it doesn't look like part of the same set, regenerate it on fal.ai first. A still costs seconds; a bad clip costs Flow credits.
2. **Start the video from the still,** never from text alone. The still carries the style.
3. **Paste the clip's prompt.** It describes only the motion, for example "slow push-in, the planes swerve through the flock". Describing the style again makes the video model reinterpret it.
4. **Use Veo 3.1 Lite every time, one video per request,** and one of a small set of camera moves: push-in, pan, or static. Lite costs 10 credits for up to 8 seconds at 720p. Veo 3.1 Fast and Quality retire on 5 December 2026.
5. **Generate, and redo the clip if it has glitches:** extra fingers, melting planes, text, the wrong flag.
6. **Download the best take** and save it under the name on the shot sheet, e.g. `day3-unhinged.mp4`. The publish script finds each clip by its name.

### Before the first week

Build the style kit and the library once, in this order:

1. Choose the style and write the style rules.
2. Make the golden images.
3. Train the LoRA.
4. Draw the character sheets and place plates.
5. Make the 12 or so England and German library clips, the same way as the weekly ones.

After that, each week's work is mostly the 7 unhinged clips.

## Cost (checked 2026-12-01)

Felix and Willy both have Google AI Plus, so the videos cost no extra money as long as they fit in Flow's credits.

| Item | Per week | How it adds up |
|---|---|---|
| Flow videos | $0 | 7 clips × about 3 takes × 10 credits (Veo 3.1 Lite) = about 210 credits |
| fal.ai stills | about $1–2 | About 30 images (7 stills, about 4 tries each) at $0.02–0.075 per image of about 1 megapixel |
| Claude writing | about $1 | A few calls a week with Claude Opus 5.5 ($4 / $20 per million tokens in / out). $0 extra if the writing step runs in Claude Code on an existing plan. |
| Scheduled job | $0 | A PC, or GitHub Actions' free minutes |
| **Total** | **about $2–3** | About $10–15 a month |

**One-time, before the first week:** about $20–35 on fal.ai. That covers a few hundred images to find the golden set, 2–3 LoRA training runs at about $4–5 each, the character sheets, the place plates and the library stills. The 12 library clips take about 360 Flow credits, spread over a few days.

**Time:** making the clips by hand takes part of every weekend.

### Flow credits

From Google's Flow help page:

- Each Google AI Plus account gets **50 credits a day** plus **200 a month**. Neither rolls over.
- Veo 3.1 Lite costs 10 credits per clip (up to 8 seconds, 720p).
- A request that makes 2 videos costs 2 generations, so set it to one video.

Two accounts give 100 credits a day, which is 10 Lite clips a day. A week's 21 takes fit in two days of daily credits, for example Saturday and Sunday. Doing all of them in one day uses about 110 of the monthly credits each week, more than the 400 a month the two accounts get together.

Prices and credit rules change, so recheck them before relying on these numbers.

## Open problems

1. **Playing video in the Reddit game.** Devvit blocks loading files from other sites; that's why every texture is drawn in code. There are two options to test:
   - bundle the clips into the app upload, though the library plus each week's 7 clips may exceed the size limit;
   - host them with Reddit's own media upload.

   Test this first. If video can't play in the game, the plan changes.
2. **Delivering a new week every week.** Today the content is built into the app and loops every 7 days (`day % 7`). Weekly content needs either a new app version each week or the week stored in Redis. A new version is simplest, but check whether Reddit reviews every version.
3. **Approval.** The AI-written lines can be off in tone or history, so a person reads the week before it goes live (step 7). The clips are checked as they're made (step 6).
4. **Spoilers.** `/api/init` already sends the whole puzzle (see [Known gaps](tech-stacks.md#known-gaps)). With endings it would also send all three words. That's fine for now, but fix it before a leaderboard.
