# Gameplay

Codebreaker is a daily Enigma puzzle. Each day a new German intercept arrives, and the player breaks it on a 3D Enigma I, the way Bletchley Park did. Each step is a real codebreaking step: find the crib, let the Bombe find the rotor settings, then work out the rest of the key by hand.

The machine is the centre of the game. Every beat happens on it or on the paper tape under it.

## The daily rhythm

- One intercept a day. The key changes at **00:00 UTC**.
- On Reddit, the app posts each day's intercept automatically. The first result a player gets for a day counts; replays are for fun and aren't scored.
- **Streak:** days broken in a row. Missing a day or losing an intercept ends it.
- **Rank** depends on the total number of intercepts broken:

  | Breaks | Rank |
  |---|---|
  | 0 | Recruit |
  | 1 | Wren |
  | 3 | Indexer |
  | 7 | Cribster |
  | 14 | Cryptanalyst |
  | 30 | Head of Hut |

## Home screen

The game opens on the machine. Before starting, the player can operate it like the real thing:

- type on the keyboard, or tap the machine's keys: the right rotor clicks on and a lamp lights the enciphered letter;
- turn the rotors with the thumbwheels;
- read the slip under the machine, which logs every key pressed and lamp lit.

Tapping the machine starts the day's intercept.

## Two game modes

| | Week mode | Classic |
|---|---|---|
| Where | **Reddit default** (`DEFAULT_MODE` in `src/server/api.ts`) | Local default; `?mode=week` switches |
| A day is | 2–4 chained puzzles | crib → Bombe run → cables |
| Content | 7-day story (`week.json`), repeats weekly | 82 intercepts (`puzzles.json`) |

### A week-mode day

Every day starts with the crib hunt. The other stages vary, always in Bletchley's order:

**crib hunt → menu loop → Bombe run → rotor turnover → cables**

1. **Crib hunt.** Each operator has a habit that gives away part of the message: KESTREL never misses the Biscay weather report, OSPREY always opens with "attention all stations". The player slides that phrase (the crib) along the intercept. Enigma never encrypts a letter as itself, so a spot where a crib letter sits on its twin is impossible. Tap a twin to rule the spot out for free. Press **Lock** on the spot you think is clean. A wrong Lock is a miss. A row of pips tracks all ~20 spots. Nothing turns red by itself.
2. **Menu loop** (some days). The crib is laid over its stretch of cipher. Each column links two letters. The player taps columns until the links close a loop. Loops are what gave the Bombe something to test.
3. **Bombe run** (watched). The machine tests rotor settings. A wrong setting lights every wire (a contradiction); the stop lights one. The run recovers the rotor settings and most cables.
4. **Rotor turnover** (some days). The decrypt turns to noise where the middle rotor should have kicked over. The player reads the small window letter at that spot and names the right-hand rotor using Bletchley's rule, *Royal Flags Wave Kings Above* (rotors I–V kick at R, F, W, K, A).
5. **Cables.** Up to 3 cables are still missing, so some letters come out swapped (WEAXHER). The player reads the swaps out of the message and plugs them until the decrypt reads clean.

Three mistakes are allowed across the whole day (Expert). After the third, the intercept is lost.

### A classic day

Slide the crib → watch the Bombe run → fix 2–3 swapped cables.

## Relaxed and Expert

The player picks the mode with the button in the HUD. It's saved on the device.

| | Relaxed (default) | Expert |
|---|---|---|
| Crib hunt | spots marked | no marked spots |
| Cables | tap a wrong letter, pick what it should read; the cable goes in by itself | tap two sockets on the plugboard |
| Wrong moves | cost stars | 3 mistakes lose the day (week mode) |
| Timer | hidden | shown |

**Help** is there when stuck. Each press is more direct: it crosses off crib spots, glows a loop column, marks where the noise starts, or marks a wrong word. Each help costs a star.

**Stars** (1–3) = 3 − helps − ½ × slips, never below 1 unless the day is lost.

The first time through, a ghost fingertip coaches each new action with one line of text.

## Result screen

- The decrypted message, stamped **BROKEN** or **LOST**, with the operator's call sign.
- Stars, time, and either helps/slips (Relaxed) or puzzles/mistakes (Expert).
- Week mode: a trail of every move in order, 🟩 right and 🟥 wrong.
- Rank, streak, and "Clean break" for a run with no helps, slips, misses or mistakes.
- **Post result** (Reddit) or **Copy result** (local): a spoiler-free summary for the thread, for example:

  ```
  Codebreaker No. 5: broken in 3:12 ★★☆ · Expert
  Crib · Menu · Bombe · Cables
  🟩🟩🟥🟩🟩🟩
  ```

- **Send a coded comment** (players who broke the day only): up to 120 letters, enciphered on today's key with word breaks kept, posted to the thread as the player. Only players who broke the same intercept can read it in the game. 5 per player per day. Moderators can decode any comment from the comment menu.
- **Inspect machine** goes back to the machine.

## On Reddit

- **Feed card** (`splash.html`): today's intercept, how many players broke it, a locked view of the coded thread, and the button into the full game.
- **Post title:** `Codebreaker · Intercept No. N from OSPREY · 30 Nov 2026`.
- Logged-out players can play, but nothing is saved.

## The week story

| Day | Operator | Message | Stages |
|---|---|---|---|
| 1 | OSPREY | Attention all stations: convoy sails Friday | crib, cables |
| 2 | KESTREL | Biscay weather report: fog will hide the convoy | crib, turnover, cables |
| 3 | MERLIN | To the fleet commander: a spy is aboard the ship | crib, cables |
| 4 | HERON | The cook has vanished, nothing else to report | crib, menu, turnover |
| 5 | CURLEW | Noon position report: empty lifeboat sighted | crib, menu, cables |
| 6 | MERLIN | To the fleet commander: the cook was their spy | crib, menu, turnover, cables |
| 7 | OSPREY | Attention all stations: the convoy turns back | crib, cables |

---

## Planned: two-part intercept and three endings (not built)

**Goal:** what the player decrypts decides how the day ends. Every day has three endings:

- **England** wins. This is the true ending, and the hard one to reach.
- **Germany** wins.
- **Unhinged:** something absurd happens, and nobody wins.

The machine can only hide a different **word** in the same cipher, not a whole sentence (see [content.md](content.md#planned-hidden-endings)). So the ending comes from a short **part 2** of the message, and a video shows what happened.

### Flow

1. **Part 1** is today's puzzle, unchanged. Its decrypt ends on a cliffhanger:
   > ATTENTION ALL STATIONS · CONVOY SAILS FRIDAY · TARGET FOLLOWS
2. **Part 2** arrives as a second tape strip, following the real German procedure from 1940: a start setting sent in the clear, the real rotor key encrypted, then five cipher letters.
   > PART 2 · **GKW XQR** · XMAAQ
3. The player works the machine by hand, with the controls from the home screen:
   1. Turn the rotors to **G K W**.
   2. Type **X Q R**. The lamps light **P D P**, and the slip logs them.
   3. Turn the rotors to **P D P**.
   4. Press **Print part 2**. One try. The machine types the cipher and the tape prints the word.
4. The ending plays: the printed word, a short video, then one line about what happened.

### The three endings (example: Dover)

The words are examples. Each day has its own.

| What the player did | Tape prints | Ending |
|---|---|---|
| Exact procedure | **DOVER**, the real target | ✅ **England:** *The guns at Dover were waiting. The raid turned back over the Channel.* |
| Set the rotors to GKW and printed (used the clear group as the key) | **LEEDS**, a decoy | 🔥 **German:** *Every fighter in England circled Leeds. Dover burned.* |
| Typed XQR, then printed without setting PDP | **GEESE** | 🤪 **Unhinged:** *Both air forces spent Friday chasing the same flock of geese over Kent. The geese won.* |
| Anything else: wrong cables, a rotor one notch off, extra key presses | gibberish | 🔥 **German:** *HQ couldn't read it. Nobody warned Dover.* |
| Lost part 1 (out of mistakes) | nothing; part 2 never arrives | 🔥 **German:** *The intercept went unread. Dover burned.* |

- **England** has exactly one path.
- **German** is the default. The decoy, gibberish and a lost part 1 all lead there. They share one video; only the line changes.
- **Unhinged** is the "so close" slip: the player did the hard part and fumbled the last step.

### What keeps the England ending hard

- **The decoy looks right.** LEEDS is a real town, so reading the word can't tell the player it's wrong. Only the procedure proves it. A confident wrong reading is worse than none.
- **German is the default.** Every slip but one hands Germany the day.
- **One print, no preview.** The tape stays blank until you print, so the player can't turn the rotors until a sensible word appears.
- **The procedure is taught once.** The coach walks through it on the first part 2, then never again.
- **Expert hides the labels.** Relaxed shows "start GKW · key XQR"; Expert shows only "GKW XQR".
- **Only the exact path works.** Any rotor one notch off prints gibberish.

### How the ending plays

1. **The tape prints the word**, in the game. The machine is the reveal.
2. **A video of 6–8 seconds** shows what happened: guns waiting on the cliffs, fighters circling the wrong town, planes swerving through geese.
3. **A card with the ending line**, in the game's own typeface.

The videos contain no text. The game draws every word, so nothing comes out garbled. The England and German videos come from a library made once, so the art stays the same from day to day. Only the unhinged video is new each day. See [weekly-pipeline.md](weekly-pipeline.md#clip-library).

### Scoring

- **Stars and mistakes** measure how cleanly part 1 was broken.
- **The ending** measures whether the job was finished.
- They're separate: three stars and the geese ending is possible, and part of the joke.

### Result screen additions

- How today's players split across the endings, shown only after the player's own ending, e.g. "England 14% · German 52% · Unhinged 34%". This needs one counter per ending next to the existing `stats:{mode}:{day}` counters.
- The shared result names the ending (✅ England, 🔥 German, 🤪 Unhinged), never the word. Flag emoji show as plain letters on Windows, so they're left out.

### Ideas not decided

From the 2026-11-30 planning notes, not chosen:

- a daily leaderboard (accuracy, mistakes, hints, time);
- a shared war-progress meter that all players' results move.
