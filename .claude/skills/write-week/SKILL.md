---
name: write-week
description: Write the next week of Codebreaker content (content/weeks/week-NN.json) right here in Claude, with no API key, then check it and build its puzzles. Use when asked to write, make or prepare the next week, week N, or a new week of intercepts, story or endings for the weekly update.
---

# Write the next week

The weekly update is done by a dev in Claude: you write the week, the code ciphers it. Never encrypt anything yourself.

1. Run `npm run week:brief` (or `npm run week:brief -- --week N`). It prints the week number and dates, last week's plot, the operators so far, and the words that can't be reused.
2. Read `content/story-guide.md` (tone, story, rules) and last week's file from the brief.
3. Write `content/weeks/week-NN.json` in the same shape as `content/weeks/week-01.json`: `week`, `plot` (a few sentences, with loose ends for next week), and 7 `days`, each with
   - `operator` `{ callSign, habit, crib }`,
   - `message` (capitals and single spaces; **37–39 letters** not counting spaces; contains the crib once),
   - `stages` (`crib` first, then any of `menu`, `turnover`, `cryptogram` in that order),
   - `swaps` (2–3 with `cryptogram`, else 0),
   - `part2` `{ england, german, unhinged, lines: { england, decoy, unhinged, gibberish, lost }, scenes: { england: { shot, camera, beats, sound, captions }, german: { … }, unhinged: { … } } }`: three new clips a day, never reused. Each clip's Flow prompt is detailed: a camera move with energy, three timed beats (start, build, payoff) and what's heard. `captions` are the two lines the game types over the clip, the setup then the punchline (64 characters at most each): they make the joke land. The story guide says what each clip shows and how to write all of it.

   Make one day a week a **creature day** (optional, never more than one): add `"creature": "seagull"` or `"cat"` to its `part2`. In part 2 that creature lands on the rotors and, left there, jams them so the tape prints the unhinged word. So that day's unhinged word and scene are about the creature: name it in the unhinged `shot` or `beats` (a gull that ate the message, a cat asleep on the rotors and what came of it). Pick a day whose story fits it; a different day from last week's keeps it a surprise.

   Leave out `clips` and `right`. Count the letters of every message and crib before saving. Keep messages to 37–38 letters where you can: 39 builds much slower.

   Pick part 2 words that hide easily in one cipher: **no repeated letters within a word, and no letter in the same place in two of the day's words** (LEWIS and SEALS both end in S: that set never built). Places and things with five different letters fit best.
4. Run `npm run week:check -- --week N`. Fix every problem it lists (✗) and every slow word set it flags (!) by changing a word, and run it again until it passes. It takes about 20 seconds.
5. Show the user the week, one line per day (operator, message, the three words), and get their OK before building. Change what they ask for and check again.
6. Run `npm run week:prep -- --week N` in the background: it builds the puzzles (15–30 minutes; each day prints as it finishes), makes the stills if `FAL_KEY` is in `.env`, and writes the shot sheet. A day that can't fit gives up after 40 minutes and names its words; one that fails for another reason names it. Change that day (a word, or reword the message keeping the crib), check again, and run it again: days that already built are kept, and only new or edited days rebuild. Editing only the lines, habit or prompts never needs a rebuild.
7. Once the stills are made, look at every one (`content/weeks/week-NN/stills/dayD-<ending>.png`; three side by side per day is quickest) and fit its scene's `camera`, `beats`, `sound` and `captions` to what the picture actually shows. The image model often changes the scene: in week 1 it drew a whole surfaced U-boat where the shot asked for a periscope, put the llama in a boat rather than the hold, and sat a pianist at the piano. The still is the clip's first frame, so a prompt about things that aren't in it confuses Flow. Then run `npm run week:check -- --week N` and `npm run week:sheet -- --week N` again.
8. Tell the user where the shot sheet is (`content/weeks/week-NN/shot-sheet.html`) and what's next: make the 21 clips in Flow (three or four a day, since Flow's daily credits don't roll over), `npm run week:publish -- --week N` (add `--allow-missing` to go live without clips), then `npm run upload`.

Don't upload, publish, commit or push unless the user asks.
