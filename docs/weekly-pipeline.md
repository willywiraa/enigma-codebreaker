# Weekly pipeline (planned, not built)

Every week a job prepares the next 7 days: the puzzles, three endings for each day, and a still image and prompt for each ending's video. Willy or Felix then make the videos by hand in Google Flow. Reddit never runs out of intercepts, and each week tells a new story.

None of this is built. Solve the [open problems](#open-problems) first, especially playing video inside the Reddit game.

## What a week contains

- **7 days.** Each has an operator, the part 1 message and crib, the day's stages, part 2 with its three words, and the ending lines. [content.md](content.md#planned-hidden-endings) lists what a day needs.
- **21 videos:** 3 a day (England, German, unhinged), 6–8 seconds each. That's about 3 minutes of video a week.
- **A story that continues.** Each week picks up where the last one ended.

## The steps

| Step | Done by | Output |
|---|---|---|
| 1. Write the week | An AI (e.g. Claude), given the story guide and last week's plot | 7 days of messages, cribs, stages, the 3 words, ending lines and shot prompts |
| 2. Check the writing | Script | Letters only, lengths, crib rules, no repeated words |
| 3. Build the puzzles | Our generators plus the endings search | The week's puzzles, keys and part 2. Anything that doesn't fit goes back to step 1 with the reason. |
| 4. Still images | fal.ai | 21 images, one first frame for each video |
| 5. Shot sheet | Script | One page listing each clip: its still, its prompt, its file name |
| 6. Videos | Willy or Felix, **by hand in Google Flow** | 21 clips, each started from its still |
| 7. Check and publish | Willy or Felix, then a script | Read the week's lines, drop in the clips, and the week goes live |

Steps 1–5 run on their own. Steps 6 and 7 are done by a person.

**When:** the plan is Sunday. Running steps 1–5 on Friday instead leaves the weekend to make the videos before Monday 00:00 UTC.

### Rules for the writing step

- **The AI writes; the code ciphers.** Language models can't run Enigma reliably, so the AI never encrypts anything. The generators do the encryption and check fairness, as they do now.
- **Messages and cribs follow the week rules** in [content.md](content.md#what-makes-a-puzzle-fair): 37–39 letters, a 19–20-letter crib, at most 3 missing cables.
- **Every day starts with the crib hunt.** Any mix of menu loop, turnover and cables can follow, in Bletchley's order.
- **The three words are five letters each.** The true word is the real target, the decoy a believable wrong one, and the unhinged word absurd. No word repeats within 8 weeks.
- **A new operator needs a habit** that gives away their crib, written as one short line.

## The look

### Ending videos

Each ending plays in three beats. The tape prints the word in the game, then the video plays, then a card shows the ending line. See [gameplay.md](gameplay.md#how-the-ending-plays).

**No text inside the videos.** Video models garble letters, and the word and the line must be exact, so the game draws all text itself.

### Keeping the design consistent

- **A style guide, written once.** It sets the art direction (for example a 1940s poster or newsreel look), a palette matched to the game, lighting and film grain. It also fixes one frame shape, chosen to fit a phone. Every prompt starts from it.
- **A trained style.** A style add-on (a LoRA) is trained on fal.ai from about 20–30 approved images, so every new image shares the look.
- **Fixed characters and places.** Their reference images go into every generation:
  - characters: a Wren at Bletchley, an RAF controller, a German commander, the radio operators, the cook;
  - places: Dover's cliffs, Hut 6, the Channel, a U-boat pen.
- **Each clip starts from a fal.ai still,** so the video model animates our look instead of inventing its own.
- **German uniforms and flags stay generic, with no swastikas.** That's safer with both the image models and Reddit.

### Shot templates

Every week reuses the same three templates. Only the subject changes.

| Ending | Mood | Example shot |
|---|---|---|
| England | Calm, a win | Guns on the white cliffs at dusk; bombers turning back over the Channel |
| German | Loss | Fighters circling empty sky over the decoy town; smoke rising over Dover |
| Unhinged | Absurd | RAF and Luftwaffe planes swerving through one enormous flock of geese |

## Tools

| Job | Tool |
|---|---|
| Writing | Claude (or another language model) through its API |
| Puzzles | Our generators: `scripts/generate-week.ts` plus the endings search |
| Stills | fal.ai: an image model with the trained style |
| Video | Google Flow, by hand |
| Runs on | Steps 1–5: a scheduled job on a PC or GitHub Actions that holds the API keys. Not on Reddit. |

### Making the videos in Flow

For each of the 21 clips on the shot sheet:

1. Start a video from the clip's still image.
2. Paste the clip's prompt.
3. Generate, and redo it if the clip has glitches: extra fingers, melting planes, text, the wrong flag.
4. Download the best take and save it under the name on the shot sheet, e.g. `day3-england.mp4`.

The publish script finds each clip by its name.

## Open problems

1. **Playing video in the Reddit game.** Devvit blocks loading files from other sites; that's why every texture is drawn in code. There are two options to test:
   - bundle each week's clips into the app upload, though 21 clips may exceed the size limit;
   - host them with Reddit's own media upload.

   Test this first. If video can't play in the game, the plan changes.
2. **Delivering a new week every week.** Today the content is built into the app and loops every 7 days (`day % 7`). Weekly content needs either a new app version each week or the week stored in Redis. A new version is simplest, but check whether Reddit reviews every version.
3. **Approval.** The AI-written lines can be off in tone or history, so a person reads the week before it goes live (step 7). The clips are checked as they're made (step 6).
4. **Cost and time.** Flow runs on the Google AI plan's monthly credits. 21 clips a week, about 170 seconds plus retakes, must fit in them; check the plan's allowance. fal.ai bills per image. Making 21 clips by hand also takes time every weekend.
5. **Spoilers.** `/api/init` already sends the whole puzzle (see [Known gaps](tech-stacks.md#known-gaps)). With endings it would also send all three words. That's fine for now, but fix it before a leaderboard.
