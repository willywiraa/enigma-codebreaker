# Story guide for the weekly writer

Claude reads this when it writes each week (`/write-week` in Claude, no API key).
Edit it to steer the story; the rules at the bottom are checked by `npm run week:check`.

## The game

Codebreaker is a daily Enigma puzzle. Each day a German radio operator's intercept
arrives and the player breaks it on the machine, the way Bletchley Park did in 1940–41.
After part 1 is broken, a five-letter **part 2** follows on its own key. What the
machine prints decides how the day ends:

- **England:** the real target, read with the exact procedure. Britain acts in time.
- **German:** a believable decoy, read by a common slip. Britain guards the wrong place.
- **Unhinged:** an absurd word, from the "so close" slip. Something ridiculous happens
  and nobody wins.

## Tone

- Wartime radio: short, flat, factual. Operators send orders and reports, never feelings.
- The ending lines are dry and specific, like a line in a history book with a straight
  face. The unhinged line is absurd but told completely seriously.
- Nothing graphic. Ships turn back, raids miss, harbours are mined; nobody is shown dying.
- Germans are "the Germans", "the wolf pack", "HQ". No Nazi symbols, names or slogans.
- Real places and real kinds of ships, planes and units of the period. No anachronisms.

## The story

- One story runs through the week and picks up where last week's ended.
- Each day moves it on a little: an order, a sighting, a loss, a discovery.
- The ending lines are what *might* have happened that day. Tomorrow's message must
  make sense whichever ending a player got, so endings change the day, not the plot.
- Recurring cast you can mention: a Wren at Bletchley, an RAF controller, a German
  commander, the radio operators, the ship's cook.

## Operators

Each message comes from an operator with a habit that gives away part of the message
(the crib). Reuse the operators you are given where they fit. A new operator needs a
bird call sign and a habit written as one short line that names the crib.

## Rules (checked by code)

- `message`: capital letters and single spaces only, **37–39 letters** (not counting
  spaces), containing the operator's crib once.
- The crib: **18–20 letters**, the operator's habitual phrase.
- `stages`: start with `crib`, then any of `menu`, `turnover`, `cryptogram` in that
  order. Vary them across the week; most days have `cryptogram`. The game skips
  `turnover` while the Rotor stage is switched off (`ROTOR_STAGE` in
  `src/shared/puzzle.ts`); keep writing it in so the week is ready when it's back on.
- `swaps`: 2 or 3 with `cryptogram`, 0 without.
- Part 2 words: five capital letters each, all three different, and no word used in the
  last 8 weeks (you are given the list). England is a real place that fits the story;
  German a believable wrong place nearby; unhinged absurd (an animal, an object, food).
  The three must hide in one cipher: no repeated letters within a word, and no letter
  in the same place in two of the words (the check scores this and stops slow sets).
- `lines`: `england`, `decoy`, `unhinged`, `gibberish` (HQ couldn't read it) and `lost`
  (the intercept went unread). One or two short sentences each, 140 characters at most.
- `scenes`: three new clips a day, one per ending, and none is ever reused. Each of
  `england`, `german` and `unhinged` is `{ shot, camera, beats, sound }`:
  - `england` shows the England line happening (the attack stopped, the convoy safe).
  - `german` shows the Germans getting away with it. This one clip plays after the
    decoy, gibberish and lost cards alike, so it must fit all three: show the German side
    winning, not where England went.
  - `unhinged` shows the absurd word, played straight.
  - `shot`: the clip's subject only, one sentence (200 characters at most), no style words
    (the look comes from the style kit), no text, signs or place names (the card names the
    place), faces small or from behind. No shot may repeat one from any earlier day.
  - `camera`: the clip's one continuous camera move, and it should have energy (120
    characters at most): a low fast tracking shot racing alongside a bow, a steep dive
    behind a bomber, a crane plunging down a cliff, a handheld rush across a deck, an orbit
    skimming the water. Never a static camera or a slow pan or push on its own: the check
    stops those.
  - `beats`: three sentences, timed across the 8-second clip (200 characters at most
    each). The **start** (0–2 s) sets off from exactly what the still shows (once the
    stills are made, check each prompt against its picture and fit it: the image model
    often changes the scene). The **build**
    (2–5 s) escalates: something big happens. The **payoff** (5–8 s) lands the ending's
    card, on a clear final image, since the card comes straight after. Write physical
    detail the video model can animate: spray, bow waves, wakes, smoke, muzzle flashes,
    searchlights, rain, wings, steam. Keep figures small, and give hands one simple job
    (lift, haul, snatch). No style words (the style kit's closing lines hold the look),
    no text, and none of the day's words, as in the shot.
  - `sound`: what's heard, in the order the beats happen (200 characters at most): Veo
    makes the sound with the picture, and the game plays it when the player's sound is
    on. Name real sounds: slapping waves, engines rising to a roar, whistling bombs,
    booming depth charges, honking geese. Only sounds in the scene itself: no score, and
    no voices or speech (Veo's come out as garbled half-words), but instruments played
    in the scene (a tuba, a pipe band) are fine. The check stops voices, speech and score.
  - `captions`: two short lines the game types over the clip (64 characters at most each),
    so players follow what they're seeing and get the joke: the **setup** shows over the
    first half, the **punchline** over the second. Write them like a dry newsreel
    narrator: what's happening, then a deadpan turn. Don't repeat the ending line (the card
    says it straight after). A caption may name the word its own ending printed ("The tape
    said WHALE."), but the German captions name none of the day's words, since that clip
    also follows the gibberish and lost cards: say what happened, never why nobody came.
    Never gloat over either side, and nobody is shown or said to die: the joke is on the
    situation, the geese or the codebreakers, never on Germans or the British.
  - Comedy in `unhinged` comes from playing the absurd thing completely straight, with a
    beat of timing: the build is the chaos, the payoff the deadpan.

  For example (week 1, day 1, England):

  ```json
  {
    "shot": "A line of destroyers waiting on a grey sea below a dark headland, a U-boat periscope turning away in the foreground",
    "camera": "Low fast dolly in skimming the waves, past the periscope towards the destroyers",
    "beats": [
      "Spray flicks off the swell as the periscope swivels, spots the line of destroyers and jerks round to flee.",
      "The lead destroyer's forward guns swing round together and her bow lifts as she surges ahead, a white bow wave curling high.",
      "Depth charges arc off her stern and burst into tall white columns as the periscope ducks under and is gone, the sea left empty."
    ],
    "sound": "wind and slapping waves, a heavy clank as the guns swing round, the destroyer's engines rising to a roar, then deep booming depth charges and falling spray",
    "captions": ["Off Malin Head, the destroyers were already waiting.", "The U-boat took one look and went straight back down."]
  }
  ```
