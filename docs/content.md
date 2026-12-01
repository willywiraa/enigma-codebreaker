# Puzzle content

How the intercepts are made, what keeps them fair, and how to add more.

## Where content lives

| File | Holds |
|---|---|
| `scripts/operators.ts` | The radio operators: call sign, habit, crib phrase |
| `scripts/generate-puzzles.ts` | Classic messages (`MESSAGES`) and the classic generator |
| `scripts/generate-week.ts` | The 7 week-mode days, their stages, the week-only longer cribs, and the week generator |
| `src/shared/puzzles.json` | Generated classic intercepts (82) |
| `src/shared/week.json` | Generated week days (7) |

Both JSON files are generated. Edit the scripts, not the JSON.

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
  "menuLoop": [3,8,12]             // week menu days: one loop that works
}
```

## Which intercept plays when

- **Classic:** epoch 2026-11-11, `day % 82`. The first repeat is on **2027-02-01**, so add more well before then.
- **Week:** epoch 2026-11-26, `day % 7`. The story loops weekly. Its days aren't tied to real weekdays.
- On Reddit, each post stores its own day and mode, so an old post keeps playing its own intercept.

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
- **Turnover:** the middle rotor kicks exactly once, well inside the message, and the decrypt is clearly noise after it. Turnover days use rotors I, III and V, so the answer changes.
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

**Week days:** edit the `WEEK` list in `scripts/generate-week.ts`, run `npm run week`, and restart `npm run dev:api` if it's running.

**New operator:** add it to `scripts/operators.ts` with a habit that gives away the crib. Write the habit as one short line: the game avoids reading-heavy text.

---

## Planned: hidden endings

This is for the two-part intercept in [gameplay.md](gameplay.md#planned-two-part-intercept-and-three-endings-not-built). Not built.

### What each day needs

- A **true word** (England ending): the real target, five letters (DOVER, MALTA, CRETE, BREST, CAIRO…).
- A **decoy word** (German ending): a believable wrong target, five letters (LEEDS, DERBY, ESSEX, TRURO, WELLS…).
- An **unhinged word**, also five letters (GEESE, SOCKS, LLAMA, SPOON…).
- **Ending lines:** England, unhinged, and German for each route (decoy, gibberish, part 1 lost).
- **The setting** of the target and the decoy (coast, city or sea), which picks the England and German clips from the [library](weekly-pipeline.md#clip-library), and **one video prompt** for the unhinged ending.
- Part 1's plaintext ends on a set-up such as TARGET FOLLOWS.

### How the generator would work

Part 2 has its own rotor start. The generator searches today's cables and part 2's settings so that one five-letter cipher reads:

- the true word on the exact procedure;
- the decoy with the rotors left on the clear group;
- the unhinged word after typing the indicator without setting the key;
- gibberish on everything else.

The clear-group slip is the most tempting one, so it carries the decoy: the most common mistake hands Germany the day.

This is the Bombe's problem run in reverse: it finds a plugboard that makes a chosen text come out of a fixed cipher at a chosen setting. Each slip leads to a known rotor setting, so the search can aim at it. Setting the rotors straight to the encrypted group can't get its own word, because where it lands depends on the cables being solved.

The generator should also check the near misses: any rotor one notch off must print gibberish, never a real word by accident.

If a day's decoy doesn't fit, the German ending falls back to gibberish only. A single hidden word fits almost every start.

### Feasibility test (2026-11-30)

These are from throwaway scripts, which aren't in the repo. Same cipher, true key vs. a slip, shared cables (at most 10), one rotor order, all 17,576 starts:

| Hidden text | Starts that work |
|---|---|
| 1 word, 5 letters | nearly all |
| 1 word, 6 letters | 37–100% |
| 9 letters | 3,274 (19%) |
| 10 letters | 80 |
| 11 letters | 6 |
| 13 letters | 0 |
| 17 letters (a full sentence) | 0, even with 13 cables |
| 2 traps × 5 letters | 2 (DOVER / GEESE / SOCKS found) |
| 2 traps × 6–9 letters | 0 |

**The budget is about 10 hidden letters per message**, shared by all the traps, because they share the same cables. Three endings use exactly that: two hidden words of 5 letters, the decoy and the unhinged word. It fits, but rarely: 2 starts for one rotor order. Searching all 60 rotor orders and the ring settings should give plenty more, but that's untested.

### Effects on the rest of the day

The hidden words fix most of today's cables (9 of 10 in the test), so part 1's crib hunt has to be found around those cables. Part 1 keeps its own rotor start, which is the freedom it needs. Expect a few minutes of generation per day, similar to now. That's an estimate.
