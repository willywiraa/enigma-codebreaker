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
  order. Vary them across the week; most days have `cryptogram`.
- `swaps`: 2 or 3 with `cryptogram`, 0 without.
- Part 2 words: five capital letters each, all three different, and no word used in the
  last 8 weeks (you are given the list). England is a real place that fits the story;
  German a believable wrong place nearby; unhinged absurd (an animal, an object, food).
  The three must hide in one cipher: no repeated letters within a word, and no letter
  in the same place in two of the words (the check scores this and stops slow sets).
- `lines`: `england`, `decoy`, `unhinged`, `gibberish` (HQ couldn't read it) and `lost`
  (the intercept went unread). One or two short sentences each, 140 characters at most.
- `scenes`: three new clips a day, one per ending, and none is ever reused. Each of
  `england`, `german` and `unhinged` is `{ shot, motion }`:
  - `england` shows the England line happening (the attack stopped, the convoy safe).
  - `german` shows the Germans getting away with it. This one clip plays after the
    decoy, gibberish and lost cards alike, so it must fit all three: show the German side
    winning, not where England went.
  - `unhinged` shows the absurd word, played straight.
  - `shot`: the clip's subject only, one sentence (200 characters at most), no style words
    (the look comes from the style kit), no text, signs or place names (the card names the
    place), faces small or from behind. No shot may repeat one from any earlier day.
  - `motion`: what moves in that clip, one short sentence (140 characters at most).
