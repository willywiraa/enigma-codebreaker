# Puzzle content

How the intercepts are made, what keeps them fair, and how to add more.

## Where content lives

| File | Holds |
|---|---|
| `scripts/operators.ts` | The radio operators: call sign, habit, crib phrase |
| `scripts/generate-puzzles.ts` | Classic messages (`MESSAGES`) and the classic generator |
| `content/weeks/week-NN.json` | Each week's 7 days: operator, message, stages, missing cables, part 2's words, ending lines and clip prompts ([weekly pipeline](weekly-pipeline.md)) |
| `scripts/generate-week.ts` | The week generator, with the part 2 search in `scripts/endings.ts` |
| `src/shared/puzzles.json` | Generated classic intercepts (82) |
| `src/shared/week.json` | Generated week days, every week in order |
| `content/tutorial/tutorial.json` | The training intercept, written like a day of a week file ([the tutorial](#the-tutorial)) |
| `src/shared/tutorial.json` | The generated training intercept (ships in the game) |
| `content/music/` | The three background tracks and the prompts they were made from; `npm run music` readies them into `public/music/` ([music](../content/music/README.md)) |

Both JSON files are generated. Edit the scripts or the week files, not the JSON.

## The tutorial

Training is one fixed intercept (ROBIN, "WEATHER REPORT CHANNEL CLEAR BOMBERS AT DAWN": crib, menu and two missing cables (it had the Rotor stage, with rotor III, until that was switched off), and a part 2 with DOVER, ELHAM and SCONE). It's written in `content/tutorial/tutorial.json` exactly like a day of a week file and checked by the same rules.

```
npm run tutorial              # builds it if the message, crib, stages or words changed (minutes), else copies lines, captions and clips in
npm run tutorial -- --rebuild # builds it again anyway
npm run tutorial -- --stills  # first makes any missing stills on fal.ai (--force all three, --ending german one, --seed 7 a new look)
```

It writes `src/shared/tutorial.json` and `content/tutorial/shot-sheet.md`: each ending's still prompt and Flow prompt, made like a day's clips. Save the stills as `content/tutorial/stills/<ending>.png` and the clips as `content/tutorial/clips/<ending>.mp4` (england, german, unhinged), then run `npm run tutorial` again: it finishes them into `public/clips/tutorial/` and the game plays them. Until a clip is made its still stands in; with neither, the ending shows its card alone. The tutorial's clips never retire.

## Anatomy of a puzzle

```jsonc
{
  "operator": { "callSign": "OSPREY", "habit": "Always opens with attention all stations.", "crib": "ATTENTION ALL STATIONS" },
  "plaintext": "ATTENTION ALL STATIONS CONVOY SAILS FRIDAY",
  "crib": "ATTENTIONALLSTATIONS",   // letters only
  "cribPos": 0,                    // where the crib sits in the letters
  "cipher": "SVXNENUEZGJ…",
  "key": { "rotors": ["III","I","IV"], "rings": [2,22,22], "positions": [2,4,3], "plugs": ["KT","CF", …] },
  "given": ["AZ","DV", …],         // cables the Bombe run hands over
  "missing": ["CF","BI","OW"],     // cables the player works out
  "stages": ["crib","cryptogram"], // week mode only
  "turnoverAt": 17,                // week turnover days: where the middle rotor kicks
  "menuLoop": [3,8,12],            // week menu days: one loop that works
  "part2": {                       // week days: the follow-up that decides the ending
    "clear": "OGD", "indicator": "HAA", "cipher": "NSNAS",
    "words": { "england": "MALIN", "german": "CLYDE", "unhinged": "GEESE" },
    "lines": { "england": "…", "decoy": "…", "unhinged": "…", "gibberish": "…", "lost": "…" },
    "clips": { "england": "week-01/day1-england.mp4", "german": "week-01/day1-german.mp4", "unhinged": "week-01/day1-unhinged.mp4" }
  }
}
```

## Which intercept plays when

- **Classic:** epoch 2026-11-11, `day % 82`. The first repeat is on **2027-02-01**, so add more well before then.
- **Week:** epoch 2026-12-06 (a Sunday), day N plays `week.json[N]`. Each week appends 7 days; past the last built day it loops from the start.
- On Reddit, each post stores its own day and mode, so an old post keeps playing its own intercept.

### Restarting the run

`WEEK_EPOCH_UTC` in `src/shared/puzzle.ts` names the run (`RUN`, its date), and all saved data lives under it: every Redis key on Reddit is prefixed with it (`src/server/devvit-env.ts`), and so is the local progress key. Moving the epoch therefore starts everything afresh: the scheduler posts Intercept No. 1 again, and players' progress, the day stats and the comment limits all start empty. Devvit's Redis can't list keys to delete them, so the old run's keys stay behind, unread.

The posts of the old run aren't touched: a moderator removes them by hand on Reddit. Left up, an old post still plays its own day.

The run was restarted once: the first started Thursday 26 Nov 2026, and week 1 started again on Sunday 6 Dec 2026.

## What makes a puzzle fair

Every key is found by search, so each day is solvable and about as hard as the last.

**Classic** (`generate-puzzles.ts`):
- The crib fits the cipher in exactly **one** spot with no letter on its twin.
- The missing cables never touch a cipher letter, so a wrong letter is a clean swap (WEAXHER → WEATHER), never noise.
- Each missing cable garbles at least 2 letters, so the player sees a pattern ("every H reads Y").
- 4–8 letters are wrong in all, at most about a third of the message.
- At least one missing cable shows inside the crib (the way in) and at least one outside it, so the player has to read the message.

**Week** (`generate-week.ts`), per stage:
- **Crib:** exactly one clean spot out of about 20. Messages run 37–39 letters with 19–20-letter cribs.
- **Menu:** the crib's letter pairs contain a loop of 3–6 letters.
- **Turnover** (the Rotor stage, switched off for now): the middle rotor kicks exactly once, well inside the message, and the decrypt is clearly noise after it. Turnover days use rotors I, III and V, so the answer changes.
- **Cables:** each missing cable is a clean two-way swap that garbles 2+ letters. 25–45% of the message is garbled. The crib gives away some swaps, never all.

Week keys are built in order: missing cables first, then rotor settings that keep those letters out of the cipher, then the given cables.

### Measured limits

The crib hunt needs a crib about half the message long, or the crib fits in more than one spot. The odds that a random key gives exactly one fit:

| Message | Crib | Odds |
|---|---|---|
| 27 | 14 | 1 in 33,000 |
| 32–36 | 14 | under 1 in 200,000 (impractical) |
| 38 | 19 | 1 in 40,000 |
| 40 | 20 | 1 in 100,000 |

- The crib hunt also needs **3 missing cables or fewer**. More makes a unique fit too rare.
- Classic messages of 20–28 letters with 12–15-letter cribs generate reliably.

## Adding content

**Classic intercepts:**

1. Append to `MESSAGES` in `scripts/generate-puzzles.ts` as `[OPERATOR, 'PLAIN TEXT', missingCables]`. **Append only.** Each puzzle's seed comes from its position, so reordering changes past days.
2. Run `npm run puzzles:new`. It generates only the new entries, up to about 165 s each.
3. `npm run puzzles` regenerates everything (about 15 min for 60 puzzles) and writes the file only at the end, so run it in the background.

Known issue: under the current stricter rules, the full regeneration fails on #13 and #44 (3-cable puzzles), so `puzzles.json` still comes from the older rules. The fix is to drop those two to 2 cables.

**Week days:** each week is a file in `content/weeks/`, written by the [weekly pipeline](weekly-pipeline.md) (or by hand). Check it with `npm run week:check`, build the new days with `npm run week:new`, and restart `npm run dev:api` if it's running. `npm run week` rebuilds every day (only cheap before launch: it changes past days' keys); `npm run week -- --day 9` rebuilds one.

**New operator:** add it to `scripts/operators.ts` with a habit that gives away the crib. Write the habit as one short line: the game avoids reading-heavy text.

---

## Hidden endings

This is how part 2 is built (the player's side is in [gameplay.md](gameplay.md#part-2-and-the-three-endings)).

### What each day needs

In the week file, `part2` holds:

- `england`: the **true word**, the real target, five letters (MALIN, LUNDY, FOWEY…).
- `german`: the **decoy**, a believable wrong target, five letters (CLYDE, WIGHT, POOLE…).
- `unhinged`: an **absurd word**, also five letters (GEESE, WHALE, LLAMA…).
- `lines`: `england`, `decoy`, `unhinged`, `gibberish` and `lost`.
- `scenes`: one per ending (`england`, `german`, `unhinged`), each a `shot` (the clip's subject, for its still), a `camera` (its one camera move) three `beats` (the start, the build and the payoff, timed across the clip) and a `sound` (what's heard, in order), which make its Flow prompt, and two `captions` the game types over the clip (the setup and the punchline, 64 characters at most each; not part of the prompt). Every day gets three new clips and none is ever reused; see [weekly-pipeline.md](weekly-pipeline.md#three-new-clips-a-day).

The week file never names a creature: part 2's [visitor](gameplay.md#visitors) is picked at random for each player, so no clip can show it.

No word repeats within 8 weeks (`npm run week:check`).

### How the generator works

The 1940 procedure gives three rotor settings to aim at: the message key K (the exact procedure), the clear group G (the decoy slip), and G stepped three times (the indicator typed, then printed). Write a_i for what the i-th cipher letter becomes through the cables, and R for the bare rotor wiring at each press. Decrypting from any setting gives cable(R(a_i)), so each letter needs

- cable(true_i) = R_K[i](a_i)
- cable(decoy_i) = R_G[i](a_i)
- cable(unhinged_i) = R_G[i+3](a_i)

Picking a_i fixes three cable ends at once, so a depth-first search over the five a_i (26 choices each) finds a consistent plugboard quickly, or proves there is none for that K and G. This is the Bombe's problem run in reverse. The cipher letters are read back once the board is complete. `scripts/endings.ts` holds the search; `scripts/test-endings.ts` checks every built day against the real machine.

A day's key is then built in this order (`scripts/generate-week.ts`):

1. Rotor order and ring settings (turnover days keep their right-hand rotor).
2. **Part 2:** random K and G until the three words fit with at most 8 cables.
3. **The missing cables** for the Cables stage: each one either a cable part 2 already fixed or two letters it left open.
4. **Part 1's rotor start**, which part 2 doesn't touch: every one of the 17,576 starts, in random order. With most cables fixed, a start passes only if the rotors keep every swapped letter, and every letter whose cable is fixed, out of the missing letters. A precomputed table of the rotor wiring at all 17,576 settings (`Scrambler`) makes each start a few lookups.
5. **The cables part 2 left open**, chosen per letter as before, then the usual crib, menu and turnover checks.
6. **Near misses:** any rotor one notch off K or G, the indicator half typed or typed once too often, or the indicator used as the setting must print none of the day's or week's words. If one does, other cables are tried.

### Measured

| | |
|---|---|
| Part 2 fits (K and G tried at random, at most 8 cables) | about 1 in 200 to 1 in 5,000 pairs for most word sets, 25–230 ms per fit. Sets with repeated letters, or the same letter in the same place in two words, fit far less: BARRA / LEWIS / SEALS 0 in 27,000. `npm run week:check` scores each day (fits in 9,000 tries) and stops sets under 2. |
| Cables part 2 fixes | 6–8 of 10 |
| Part 1 starts that give a unique crib with part 2's cables fixed | about 1 in 10,000 |
| Week 1, per day (2026-12-01, this PC) | day 4 (no Cables stage) 0.2 s; day 1 29 s; days 7, 6, 5 and 3 5–11 min; day 2 (39 letters, turnover and Cables) 14.5 min |
| A whole week | about 15 min, the days built in parallel |

The earlier feasibility test (2026-11-30, two traps one notch off the key) found the same budget: about 10 hidden letters per message, shared by all the traps, which is exactly two five-letter words beside the true one. Whole sentences don't fit.
