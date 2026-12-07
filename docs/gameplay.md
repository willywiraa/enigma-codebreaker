# Gameplay

Codebreaker is a daily Enigma puzzle. Each day a new German intercept arrives, and the player breaks it on a 3D Enigma I, the way Bletchley Park did. Each step is a real codebreaking step: find the crib, let the Bombe find the rotor settings, then work out the rest of the key by hand.

The machine is the centre of the game. Every beat happens on it or on the paper tape under it.

## The daily rhythm

- One intercept a day. The key changes at **00:00 UTC**.
- On Reddit, the app posts each day's intercept automatically. The first result a player gets for a day counts; replays are for fun and aren't scored.
- **Streak:** days broken in a row. Missing a day or losing an intercept ends it. Old posts stay playable after their day: an older day played late counts as a break, but never touches the streak, win or lose.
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

The home screen keeps to the machine and the play button: no docket of stats (streak, rank and time are on the result card). The top bar holds the brand over the day's date (no intercept number: the game and the feed card show only the date), then Relaxed/Expert, **?** (Training) and sound. A player who has finished today's intercept on Reddit gets one button, **Read the thread** (or **Your result**), to open the result card without replaying.

**Restart** (↻, at the right of the steps bar while playing, and in the result card's corner for another go): a tap arms it (it reads *Restart?*), and a second tap within 3 seconds reloads the page straight into the intercept: no home screen, the intro hurried. Only results are saved, never a run in progress, so the intercept starts over. A reload loses the browser's leave to make sound, so sound comes back with the next tap or key. In training it restarts training.

### The machine's pace

After the crib the Bombe counts through the settings (3.4 s), settles on the stop (2 s), and holds its lamp lit (2.4 s). The found cables snake into the plugboard, then the machine types the intercept at 0.14 s a letter. A tap hurries the cinematics outside Training. During Rotor, a swap takes about 0.9 s. The first test reads the whole intercept, pausing when the middle wheel steps. Later tests offer **Show result** during the sweep.

## Two game modes

| | Week mode | Classic |
|---|---|---|
| Where | **The default**, on Reddit (`DEFAULT_MODE` in `src/server/api.ts`) and locally | `?mode=classic` locally |
| A day is | 2–4 chained puzzles, then part 2 and one of three endings | crib → Bombe run → cables |
| Content | A new 7-day story each week (`week.json`, from `content/weeks/`) | 82 intercepts (`puzzles.json`) |

### A week-mode day

Every day starts with the crib hunt. The other stages vary, always in Bletchley's order:

**crib hunt → menu loop → Bombe run → rotor turnover → cables**

**The rotor turnover stage is switched off for now** (`ROTOR_STAGE` in `src/shared/puzzle.ts`). No day lists it: weeks 1–4 and Training had it taken out of their stages on 2026-12-07 (the puzzles themselves didn't change), and `week:check` refuses it in new weeks. If a day did list it, the game would skip it: the Bombe run names all three rotors and the machine reads the message without the broken stretch. Its code stays. To bring it back, set `ROTOR_STAGE` to `true` and write `turnover` into the days that should have it (they rebuild). Step 4 below describes it as it plays when it's on.

1. **Crib hunt.** Each operator has a habit that gives away part of the message: KESTREL never misses the Biscay weather report, OSPREY always opens with "attention all stations". The player slides that phrase (the crib) along the intercept. Enigma never encrypts a letter as itself, so a spot where a crib letter sits on its twin is impossible. Tap a twin to rule the spot out for free. Press **Lock** on the spot you think is clean. A wrong Lock is a miss. A row of pips tracks all ~20 spots. Nothing turns red by itself.
2. **Menu loop** (some days). The crib is laid over its stretch of cipher. Each column links two letters. The player taps columns until the links close a loop. Loops are what gave the Bombe something to test.
3. **Bombe run** (watched). The machine tests rotor settings. A wrong setting lights every wire (a contradiction); the stop lights one. The run recovers the rotor settings and most cables.
4. **Rotor turnover** (some days). The machine read the intercept without knowing the right-hand rotor, so the middle rotor never moved on and the message breaks partway. The rotor cover opens on the three rotors, small letters under the tape show the right rotor's window, and the letter where the middle rotor has to move gets a red box (its window letter in red) that stays put for the whole stage. The rotor box holds five rotors. Each one moves the middle rotor at its own window letter (I–V: R, F, W, K, A, Bletchley's *Royal Flags Wave Kings Above*), but a tile only says *untested* until that rotor has had a test run.
   - **Install**: tap a rotor. The machine lifts the old one out of the right-hand slot and seats the new one with a click, a brass tag over the slot names it, and its tile rises out of the row, ringed in ink.
   - **Test run · Free** reads the intercept with the installed rotor. The middle wheel thunks when it steps, and the tape marks the step with its window letter. Compare the target above the controls with each tile's saved result. On day 2, rotor II shows *2 / F, Too early*. The tape names the rotor that produced the print, even after another rotor goes into the slot.
   - **Use rotor** commits the installed rotor. If the tape shows a different run, the machine tests the installed rotor first. Committing a wrong rotor costs stars in Relaxed or a mistake in Expert and removes it from the choices.
   - When a test lands on the target, the red box turns green and the verdict reports any cable swaps still to solve. **Use rotor** locks it in. The three wheels turn together, the timing marks clear and the cover closes. On cable days the expected crib stays beside the decrypt while the player restores swaps.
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

**Help** is there when stuck. Each press is more direct: it crosses off crib spots, glows a loop column, shows the rotor reference (every rotor's letter, and the one needed), or marks a wrong word. Each help costs a star.

**Stars** (1–3) = 3 − helps − ½ × slips, never below 1 unless the day is lost.

The first time through, a ghost fingertip coaches each new action with one line of text.

## Training (the tutorial)

A first-time player (no result on record, on Reddit or this device) starts with **Training** instead of today's intercept: one fixed intercept from ROBIN that has every puzzle type and a part 2, with its own three ending clips. It goes at the player's pace, and it says why before it asks for a move, in pictures and a few words:

- **Lessons** (`Guide.teach`): a tag over what it is about, with a picture made of letter tiles and a few words of *why*, and **Next**. The game holds still under it (a tap anywhere, or Enter, is Next too; the steps bar stays free for Skip and restart). Next takes it down.
- **The player's turn**: then the guide names the goal and spotlights where to look, with no finger, so the player looks and judges. Only if they haven't found it after a few seconds (6 the first time, 4–5 after) does the finger come to the answer. A wrong move says why it was wrong.
- **The machine at its own pace**: no tap-to-hurry (see [the machine's pace](#the-machines-pace)).
- The beats, stage by stage (the long hints and the slip's written steps stay hidden):
  - **Crib**: ROBIN always starts with this (the crib's first word) · Enigma never turns a letter into itself (an A over an A, crossed). All spots but two are crossed off, the crib on the wrong one: *spot a letter on its twin* → its twin. Then: a twin, so the crib can't sit there · *no twins here: lock it*.
  - **Menu**: each column links two letters · a loop lets the Bombe test settings (the loop's letters round, W–E–R–W). The loop's columns glow: *link the glowing columns*. Then: loop closed, the Bombe can test it.
  - **Bombe**: the run, then only this setting fits the loop (its letters, lit) · cables swap letters: 8 of 10 found · the machine reads it.
  - **Rotor**: the middle rotor has to move here · small letters, the right rotor's window · each rotor moves it at its own letter, and a test shows which. Then one step at a time: *Install a rotor* (the finger comes to the right one only if they stall) · *Test it* · after a run that misses, *Too early*, *Too late* or *It never moved*, pointing at where it moved · after a run on the red box, *Use it*.
  - **Cables**: 2 cables missing, some letters are wrong. *Find a wrong letter* (the crib first); *which letter reads right?* (the word with a "?"). Then: one cable mends every E and L.
  - **Part 2**: part 2 hides its key in these (the start and the key group), then roll to the start it gives · type, the lamps light the key · roll to the key the lamps lit · print · type it, the lamps print part 2. A slip sends the guide back a step.
- It ends on a card with the three endings (the one reached, the others blurred under a "?"), **Today's intercept**, and **Another ending** to find the others on your own.
- **Skip tutorial** is on screen the whole time (on the home screen and in the steps bar). Skipping or finishing marks it done on the device: it never starts by itself again. The **?** button on the home screen plays it again.
- Nothing is scored, saved or posted. Finishing it also counts as the first-run coaching, so today's intercept starts without the ghost finger.

The tutorial intercept is `content/tutorial/tutorial.json`, built by `npm run tutorial` (see [content](content.md#the-tutorial)).

## Result screen

The card shows rather than tells: pictures in place of labelled numbers, and short button names.

- The date, the decrypted message, stars, and a **BROKEN** or **LOST** stamp. A replay adds "Replay, not scored".
- **Restart** (↻) in the top corner, on every result, lost or broken: two taps go straight back into the intercept, as a replay (see [Restart](#home-screen)). A broken day's **Another ending** goes back to part 2 only.
- One ruled line for the day:
  - Week mode: a trail of every move in order, marked in pencil: an ink tick for a right move, a red cross for a slip, each a little askew. (The shared result spells the same trail in plain ✓ and ✗, no emoji.)
  - The time.
  - The streak, beside a flame.
  - No labelled helps, slips or mistakes: the stars count the helps, and the trail shows every slip.
- The rank, then a pip for each break between it and the next rank (filled as they're earned), then the next rank's name. Example: WREN ◇◇ INDEXER. At the top rank, just its name.
- "Clean break" for a run with no helps, slips, misses or mistakes.
- **Share**: a spoiler-free summary, once per player per intercept. Locally it's copied. On Reddit it asks first: it shows the result exactly as it will be posted, and says it posts as the player, as a reply under the post's pinned results comment. Nothing posts until they tap **Post**; **Cancel** closes it. For example:

  ```
  Codebreaker No. 5: broken in 3:12 ★★☆ · Expert
  Crib · Menu · Bombe · Cables
  ✓✓✗✓✓✓
  Ending: England
  ```

  On Reddit each line is its own paragraph, since Reddit's markdown runs single line breaks together.

  Results all go under one comment per post: the app's own, pinned to the top, posted with the day's post (or with the first result, if pinning failed then). It reads "Results for Intercept No. N. Finished the intercept? Tap Share in the game to share how you did, as a reply to this comment."

- **Comment**, a coded comment (players who broke the day only): up to 120 letters, enciphered on today's key with word breaks kept, posted to the thread as the player. Only players who broke the same intercept can read it in the game. 5 per player per day. Moderators can decode any comment from the comment menu.
- Results and coded comments post **only as the player**, never by the app for them. If Reddit won't post one as the player, nothing is posted, the game says so, and they can try again: the failed try doesn't use up their one result or count towards the 5 coded comments.
- **Inspect** puts the card away to look at the machine.

## Music

Three background tracks, one at a time, quietly under the machine's own sounds: soothing and never catchy, so they don't pull at the player's attention.

| Track | Plays |
|---|---|
| start | The home screen |
| gameplay | From the tap on play: the intercept, part 2 included (and training's part 2 again, for another ending) |
| ending | After the ending's clip, on the card and the result screen; also on a result opened from home |

- **Sound starts with the first tap or key**, anywhere: browsers won't play sound before one. Where a browser allows sound straight away, the start screen's music begins as the game opens.
- **An ending's clip has the room to itself:** the gameplay music fades out as the clip starts, so the clip's own sound plays alone, and the ending's music comes in under the card after it. A still has no sound of its own, so the ending's music comes in under the still.
- **A track loops** for as long as the player stays: from a moment near its end back to one near its start that sounds the same, the two crossfaded so the join never shows.
- **The sound button** mutes the music with everything else (the setting is kept on the device). A page in the background goes quiet and carries on where it was when it comes back.
- The tracks are made in the Gemini app and readied by `npm run music`: [content/music/README.md](../content/music/README.md) has the prompts and the steps.

## On Reddit

- **Feed card** (`splash.html`): today's intercept; **Save England!** (Bletchley Park, 1940) over the day's three endings side by side, a frame from each clip (or its still until the clip is made); and the button into the full game, with the streak. Nothing else: the day's stages, how many broke it and the coded thread are in the game.
  - The German ending shows what's at stake. The England and Unhinged endings stay blurred under a big question mark until the player reaches them.
  - The cards are labelled **Good ending** (England), **Bad ending** (German) and **Secret ending** (Unhinged).
  - Once the player has finished, their ending shows, marked **Your ending**; an ending they didn't reach keeps its question mark, or dims if it was already showing.
- **Post title:** `Codebreaker · Intercept No. N from OSPREY · 30 Nov 2026`.
- Logged-out players can play, but nothing is saved.
- A post only opens on its own day or after: one whose day hasn't come (say, a post left from an earlier run, whose day number the new run hasn't reached), or any post before the run's first day, says "This intercept isn't open yet. Today's is in the newest Codebreaker post." and hands out nothing.

## The week story

Week 1 (`content/weeks/week-01.json`); from week 2 on, each week is written fresh by the [weekly pipeline](weekly-pipeline.md).

| Day | Operator | Message | Stages | Part 2: England · German · Unhinged |
|---|---|---|---|---|
| 1 | OSPREY | Attention all stations: convoy sails Friday | crib, cables | MALIN · CLYDE · GEESE |
| 2 | KESTREL | Biscay weather report: fog will hide the convoy | crib, cables | LUNDY · WIGHT · WHALE |
| 3 | MERLIN | To the fleet commander: a spy is aboard the ship | crib, cables | ARGUS · EAGLE · LLAMA |
| 4 | HERON | The cook has vanished, nothing else to report | crib, menu | FOWEY · POOLE · PIANO |
| 5 | CURLEW | Noon position report: empty lifeboat sighted | crib, menu, cables | START · BERRY · SOCKS |
| 6 | MERLIN | To the fleet commander: the cook was their spy | crib, menu, cables | FAROE · ARRAN · TUBAS |
| 7 | OSPREY | Attention all stations: the convoy turns back | crib, cables | LEITH · BLYTH · GOATS |

---

## Part 2 and the three endings

What the player decrypts decides how the day ends (week mode; classic days have no part 2). Every day has three endings:

- **England:** the warning gets through and Britain acts in time. This is the true ending, and the hard one to reach. The card's headline: "The warning got through".
- **German:** Britain guards the wrong place, or never gets the warning. "Not this time".
- **Unhinged:** something absurd happens, and nobody wins. "Nobody saw that coming".

The headlines say whether the warning landed, never which country won, so the game takes no side.

The machine can only hide a different **word** in the same cipher, not a whole sentence (see [content.md](content.md#hidden-endings)). So the ending comes from a short **part 2** of the message, and a video shows what happened.

### Flow

1. **Part 1** is today's puzzle, unchanged. Once the machine has read it out, part 2 follows.
2. **Part 2** arrives on a second slip, following the real German procedure from 1940: a start setting sent in the clear, the real rotor key encrypted, then five cipher letters.
   > PART 2 · **GKW XQR** · XMAAQ
3. The player works the machine by hand. The camera comes in close over the operator's shoulder, on the rotors, the lamps and the keys, whether the player taps, clicks or types, and on a wide screen the slip stands beside the machine instead of under it. The rotor windows stay in view on a strip above the slip. On a short screen the hint line above the machine keeps only its progress line, and the slip tightens, so the keys stay in view (the slip already lists the steps and marks the next letter).
   1. Turn the rotors to **G K W**: roll each thumbwheel by dragging it up or down. The wheel follows the finger, a notch at a time; a tap doesn't turn it. (Keyboard players can Tab to hidden arrows by the windows; a mouse wheel over a thumbwheel turns it too.)
   2. Type **X Q R**. The lamps light **P D P**, and the slip logs them.
   3. Turn the rotors to **P D P**.
   4. Press **Print** (one try), then type the five cipher letters **X M A A Q** on the machine. The rotors lock, and each key prints its lamp's letter on the slip, with the cables that are in. Only the next cipher letter goes through; any other key thunks, so a slip of the finger can't spoil the print.
   On a phone everything is typed on the machine's own keys: part 2 has no text field, so the phone's keyboard never opens.

   On Relaxed, the written steps follow the player. A step that's done is struck through and blurred. The step at hand stays plain, and the steps after it are dimmed. A step counts as done only when it's really done:
   - Step 1: the start is in the windows.
   - Step 2: the key group has been typed from the start. A wrong letter goes back to step 1, because the rotors have moved off the start.
   - Step 3: the rotors show the message key. Nudging a wheel off it makes step 3 current again.
   - Step 4: Print has been pressed and the whole message typed.

   Print works at any step. A step skipped on the way to Print stays dimmed, not struck through. The first-time coach (and training) reads the steps the same way, so a slip sends it back a step too. Code: `part2Step` in `src/client/ui/part2.ts`.
4. The ending plays: the printed word, a short video, then one line about what happened.
5. **Another ending** on the result card goes back to the slip, with the day's cables in, to print again and reach another ending. Only the first print is scored and counted in the day's split; the card marks a retry's ending "Retry · scored: England" (naming the print that counts). A lost day has no part 2 to retry.

Code: `src/client/ui/part2.ts` (the slip), `Game.part2()` in `game.ts`, `src/client/ui/ending.ts` (clip and card), and the rules in `src/shared/endings.ts`.

### The three endings (example: Dover)

The words are examples. Each day has its own.

| What the player did | Tape prints | Ending |
|---|---|---|
| Exact procedure | **DOVER**, the real target | **England:** *The guns at Dover were waiting. The raid turned back over the Channel.* |
| Set the rotors to GKW and printed (used the clear group as the key) | **LEEDS**, a decoy | **German:** *Every fighter in England circled Leeds. Dover burned.* |
| Typed XQR, then printed without setting PDP | **GEESE** | **Unhinged:** *Both air forces spent Friday chasing the same flock of geese over Kent. The geese won.* |
| Anything else: wrong cables, a rotor one notch off, extra key presses | gibberish | **German:** *HQ couldn't read it. Nobody warned Dover.* |
| Lost part 1 (out of mistakes) | nothing; part 2 never arrives | **German:** *The intercept went unread. Dover burned.* |

- **England** has exactly one path.
- **German** is the default. The decoy, gibberish and a lost part 1 all lead there. They share one video; only the line changes.
- **Unhinged** is the "so close" slip: the player did the hard part and fumbled the last step.

### What keeps the England ending hard

- **The decoy looks right.** LEEDS is a real town, so reading the word can't tell the player it's wrong. Only the procedure proves it. A confident wrong reading is worse than none.
- **German is the default.** Every slip but one hands Germany the day.
- **One print, no preview.** The tape stays blank until you print, so the player can't turn the rotors until a sensible word appears. Only the first print counts: a retry from the result card shows the other endings, but never changes the score or the day's split.
- **The procedure is taught once.** The coach walks through it on the first part 2, one step at a time as the player does each, then never again.
- **Expert hides the labels.** Relaxed labels the groups (Start, Key, Message) and lists the four steps, marking each one off as it's done, so skipping step 3 shows before Print. Expert shows only "GKW XQR XMAAQ", with no steps to mark.
- **Only the exact path works.** Any rotor one notch off prints gibberish (the generator checks every near miss).
- **No help in part 2.** The Help button is part 1 only, and part 2 doesn't add to the time.

Typing the cipher letters on the keys yourself works the way it did in 1940, so a player can read words off the lamps before printing. That doesn't give the answer away: both the true word and the decoy are real places, and only the procedure tells them apart.

### Visitors

Every part 2, a creature gets into the machine and makes mischief. Which creature, and what it gets up to, is picked at random for each player and day: the same every time that player opens the day (a retry from the result card included), and different from one player to the next. Each mischief is as likely as the next. It never comes in training.

| Mischief | Who | When it comes | What it does | Left alone |
|---|---|---|---|---|
| **Sits on the rotors** | seagull, cat, pigeon | the lamps have lit the key (step 2) | drops onto the rotor cover by the middle thumbwheel; the thumbwheels jam the moment it touches down (they still turn while it's on its way) | it settles there for good, and the rotors stay 3 steps past the start: the **unhinged word** (more key presses step them on, to gibberish) |
| **Walks the keys** | cat | the rotors show the key (step 3) | leaps onto the keys' middle row and walks it left to right; every key its front paws come to goes down through the machine, lighting its lamp and stepping the rotors on | it hops off the far end, the rotors 8 steps off the key: the player has to set them again, or the print is **gibberish** |
| **Steals a key** | seagull, pigeon | step 2 | perches on a key the message needs (never one of the key group's) and pecks at it | it flies off with the key: its letters are struck out on the slip, the key thunks, and the print skips it (a gap, and the rotors don't step), so the rest comes out **gibberish** |
| **Pulls a cable** | seagull, pigeon | step 2 | perches on the front edge, over a cable whose loss changes the print, and pecks at it | it yanks the cable out by its plug and flies off with it dangling: the print is **gibberish** |

- A **"Shoo!"** tag with a burning fuse hangs over its head. A tap on the creature before the fuse burns down (**4 seconds**, or the length of the cat's walk) sends it off with no harm done, or no more: keys the cat already walked on stay pressed.
- A tap on one that has settled on the rotors only gets a squawk, a mew or a coo, and a shrug.
- **Print** while it's still there is too late: the rotors' visitor settles, the cat hops off where it is, a key or a cable goes at once. One still on its way when Print is pressed does no harm.
- After the ending, the key or the cable is put back.

The clips never name a creature: any player may meet any of them, so the unhinged and German clips tell the day's own story.

- **Who the player is:** the Reddit username on Reddit, else an id made up once and kept on the device (`devicePlayer()` in `src/client/settings.ts`). The pick is `visitFor()` in `src/shared/creatures.ts`.
- **Seeing one locally:** `?creature=seagull` (`cat`, `pigeon`) and `?mischief=rotors` (`keys`, `steal`, `cable`) choose it, together or apart; `?creature=none` sends none.
- **The models:** all made by hand in a 3D tool, with raw exports in `content/creatures/<name>/` (not committed: they're big). `npm run creatures` readies the game's copies in `public/creatures/`: it stores each mesh compactly and shrinks the pictures to 512 px.
  - The cat is one rigged model with its own motions: the leap, idling, a walk, a restless tail, sleep and a cute shrug. Raw export `cat/cat.glb`, game copy `cat.glb` (about 0.9 MB), keeping only the motions the game plays (named in `src/shared/creatures.ts`).
  - The seagull and the pigeon can't be rigged (no rig for their wings), so each is a pair of still models: flying in to land, wings spread and feet down, and perched, wings folded. Raw exports `<bird>/<bird>-flying.glb` and `-perched.glb`, game copies of the same names (about 0.4 MB each). The game swaps one for the other as the bird lands and leaves, and gives it a squash, a fidget, a peck and a wobble from code.
  - The game fetches the day's models once part 2's camera has settled, and readies them off-screen, shadows included, so the landing never stutters.
- **The code:** `src/client/scene/creature.ts` (the creature in the scene: landing, walking, carrying), `src/client/ui/creature.ts` (the tap, the fuse and the order of things), and `Game.visitorComes()` (what each mischief does to the machine).

### How the ending plays

1. **The tape prints the word**, in the game. The machine is the reveal.
2. **A video of 6–8 seconds** shows what happened: guns waiting on the cliffs, fighters circling the wrong town, planes swerving through geese. Two captions are typed over it on paper strips, so players follow it and get the joke: the setup over the first half, the punchline over the second ("The tape said WHALE. Both air forces went looking." then "They found one. It did not notice them.").
3. **A card with the ending line**, in the game's own typeface.

The videos contain no text. The game draws every word, captions included, so nothing comes out garbled and a caption can be changed without remaking the clip. Every day has three new videos, one per ending, and none is ever reused; a style kit keeps them looking like one set. The decoy, gibberish and lost endings share the day's German video. See [weekly-pipeline.md](weekly-pipeline.md#three-new-clips-a-day).

Until an ending has a clip, its still stands in: the picture the clip will start from, fading up as the camera slowly closes in, for 5 seconds before the card, with the same two captions (an ending with no still either shows the card on its own). A clip plays with sound if the game's sound is on (and the browser allows it), else muted; a tap skips it. The music makes way for the clip ([music](#music)).

### Scoring

- **Stars and mistakes** measure how cleanly part 1 was broken.
- **The ending** measures whether the job was finished.
- They're separate: three stars and the geese ending is possible, and part of the joke.

### On the result screen

- The ending and its line, under the stamp.
- On Reddit, how today's players split across the endings, shown only after the player's own ending, e.g. "England 14% · German 52% · Unhinged 34%" (counters `stats:{mode}:{day}:ending:{england|german|unhinged}`; the server counts an ending only with a route that leads to it).
- The shared result names the ending in plain words ("Ending: England", "German" or "Unhinged"), never the word the tape printed.
- Replays play part 2 again for fun; only the first ending counts.

### Ideas not decided

From the 2026-11-30 planning notes, not chosen:

- a daily leaderboard (accuracy, mistakes, hints, time);
- a shared war-progress meter that all players' results move.
