# Codebreaker

Made by Willy and Felix.

A daily Enigma codebreaking game, built to run on Reddit (Devvit Web).

## Docs

- [Gameplay](docs/gameplay.md): how a day plays, modes, scoring, part 2 and the three endings
- [Tech stack](docs/tech-stacks.md): architecture, code layout, API, storage, builds
- [Puzzle content](docs/content.md): how intercepts are generated, fairness rules, adding more
- [Weekly pipeline](docs/weekly-pipeline.md): how a dev makes each new week: writing, puzzles, stills, clips, publishing

## Play locally

```
npm install
npm run dev                 # http://localhost:5173  (week mode, as on Reddit)
```

- `?mode=classic` plays the original single-puzzle intercepts; `&day=N` jumps to day N.
- `?creature=seagull` (`cat`, `pigeon`) and `?mischief=rotors` (`keys`, `steal`, `cable`) choose part 2's visitor, which is otherwise random for each player and day; `?creature=none` sends none ([gameplay.md](docs/gameplay.md#visitors)).
- `?tutorial` opens Training, the guided tutorial a first-time player gets (clear `cb.tutored` in localStorage to be a first-timer again).
- `?day=N` (or `?mode=…`) always plays the bundled intercept, even with `npm run dev:api` running. The ‹ › arrows next to the date step through them, up to today (never a day that hasn't come); to check an upcoming day, type `?day=N` by hand. Players on Reddit can never open a future day: a post opens only on its day.
- To play the way it works on Reddit (saved progress, the day's count, the coded comment thread), run the local stand-in server too:

```
npm run dev:api             # in a second terminal: fake player u/local_tester, in-memory storage
```

## Checks

```
npm run typecheck           # client + server
npm run test:server         # API routes against an in-memory Redis and comment thread
npm run test:enigma         # the Enigma machine against known messages
npm run test:endings        # every day's part 2: each route prints its word, near misses print gibberish
```

Training: `npm run tutorial` builds the tutorial intercept from `content/tutorial/tutorial.json` and finishes its clips ([content](docs/content.md#the-tutorial)).

Music: `npm run music` readies the three background tracks saved in `content/music/` into `public/music/`, with their loop points ([content/music](content/music/README.md)).

Content: `npm run week` rebuilds `src/shared/week.json` from `content/weeks/` (`npm run week:new` builds only days it doesn't have); `npm run puzzles` regenerates the classic set. To add intercepts, append to `MESSAGES` in `scripts/generate-puzzles.ts` and run `npm run puzzles:new`: it generates only the new ones and leaves the rest unchanged.

## Each new week

A dev runs this every 7 days on their own PC. None of it runs inside the Reddit app. The week is written in Claude, with no API key; the only key is `FAL_KEY` for the stills, in a local `.env` (gitignored).

```
/write-week                        # in Claude: writes the next week, checks it, then runs week:prep
npm run week:prep                  # check the newest week, build its puzzles, make the stills and the shot sheet
                                   # then make the 21 clips in Google Flow from the shot sheet
npm run week:publish -- --week N   # finish the clips, update week.json, keep the clips in budget
npm run upload                     # a new version takes the week live
```

Details, and the style kit to build once first: [docs/weekly-pipeline.md](docs/weekly-pipeline.md).

## On Reddit

You need a Reddit account and a small test subreddit you moderate.

1. `npm run login` — authorise the Devvit CLI with your Reddit account (opens a browser).
2. `npm run playtest` — builds the app, installs it on your test subreddit and rebuilds on every save. Run `npx devvit playtest r/YOUR_TEST_SUB` to pick the subreddit.
3. When the app installs, it posts today's intercept. Moderators can also post it from the subreddit menu: **Post today's Codebreaker intercept**. After that, a new intercept is posted every day at 00:00 UTC.
4. `npm run upload` — uploads a new version when you're happy with it.

Notes:

- The app name in `devvit.json` (`enigma-codebreaker`) must be unique on Reddit. Change it if it's taken.
- Coded comments and results post **only as the player** (Reddit API scope `user`, `SUBMIT_COMMENT`). If Reddit refuses, nothing is posted and the game shows an error; the app never posts them for the player.
- Results go as replies under one pinned app comment per post, and only after the player confirms the exact text. The app posts and pins that comment with the day's post; it needs to be a moderator of the subreddit (installed apps are).
- Coded comments can't be read without the day's key, so moderators get a comment menu item: **Decode Codebreaker comment**.
- Reddit posts play the week mode (`DEFAULT_MODE` in `src/server/api.ts`).

## Layout

- `src/client`: the webview. `splash.html` is the card in the feed; `index.html` is the full 3D game.
- `src/server`: the Devvit server. `api.ts` holds the game API (`/api/*`), `internal.ts` the scheduler, install trigger and menu items, `devvit-env.ts` the Redis and Reddit wiring.
- `src/shared`: Enigma, puzzles, progress rules and the coded-comment format, used by both sides.
- `scripts`: puzzle generators, the weekly pipeline (`week-*.ts`), tests, and `dev-api.ts` (the local stand-in server).
- `content`: the weekly content files, the story guide and the style kit.
- `public/clips`: the finished ending clips. They ship inside the app.
- `devvit.json` configures the Reddit app; `vite.devvit.config.ts` builds it (`npm run build:devvit`).
