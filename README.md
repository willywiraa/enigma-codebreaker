# Codebreaker

Made by Willy and Felix.

A daily Enigma codebreaking game, built to run on Reddit (Devvit Web).

## Docs

- [Gameplay](docs/gameplay.md): how a day plays, modes, scoring, and the planned three endings
- [Tech stack](docs/tech-stacks.md): architecture, code layout, API, storage, builds
- [Puzzle content](docs/content.md): how intercepts are generated, fairness rules, adding more
- [Weekly pipeline](docs/weekly-pipeline.md): planned weekly generation of puzzles and ending videos (not built)

## Play locally

```
npm install
npm run dev                 # http://localhost:5173  (classic game)
```

- `?mode=week` plays the week prototype (multi-puzzle days); `&day=N` jumps to day N.
- `?day=N` (or `?mode=…`) always plays the bundled intercept, even with `npm run dev:api` running. The ‹ › arrows next to the intercept number step through them.
- To play the way it works on Reddit (saved progress, the day's count, the coded comment thread), run the local stand-in server too:

```
npm run dev:api             # in a second terminal: fake player u/local_tester, in-memory storage
```

## Checks

```
npm run typecheck           # client + server
npm run test:server         # API routes against an in-memory Redis and comment thread
npm run test:enigma         # the Enigma machine against known messages
```

Content: `npm run week` regenerates `src/shared/week.json`; `npm run puzzles` regenerates the classic set. To add intercepts, append to `MESSAGES` in `scripts/generate-puzzles.ts` and run `npm run puzzles:new`: it generates only the new ones and leaves the rest unchanged.

## On Reddit

You need a Reddit account and a small test subreddit you moderate.

1. `npm run login` — authorise the Devvit CLI with your Reddit account (opens a browser).
2. `npm run playtest` — builds the app, installs it on your test subreddit and rebuilds on every save. Run `npx devvit playtest r/YOUR_TEST_SUB` to pick the subreddit.
3. When the app installs, it posts today's intercept. Moderators can also post it from the subreddit menu: **Post today's Codebreaker intercept**. After that, a new intercept is posted every day at 00:00 UTC.
4. `npm run upload` — uploads a new version when you're happy with it.

Notes:

- The app name in `devvit.json` (`enigma-codebreaker`) must be unique on Reddit. Change it if it's taken.
- Coded comments and results post **as the player** (Reddit API scope `user`). If Reddit refuses, the app posts them itself and signs them `u/name sent:`.
- Coded comments can't be read without the day's key, so moderators get a comment menu item: **Decode Codebreaker comment**.
- Reddit posts play the week mode (`DEFAULT_MODE` in `src/server/api.ts`).

## Layout

- `src/client`: the webview. `splash.html` is the card in the feed; `index.html` is the full 3D game.
- `src/server`: the Devvit server. `api.ts` holds the game API (`/api/*`), `internal.ts` the scheduler, install trigger and menu items, `devvit-env.ts` the Redis and Reddit wiring.
- `src/shared`: Enigma, puzzles, progress rules and the coded-comment format, used by both sides.
- `scripts`: puzzle generators, tests, and `dev-api.ts` (the local stand-in server).
- `devvit.json` configures the Reddit app; `vite.devvit.config.ts` builds it (`npm run build:devvit`).
