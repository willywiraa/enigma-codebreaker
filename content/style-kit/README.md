# Style kit

Made once, kept here, never changed. Every image for the ending clips starts from it,
so the art can't drift from day to day. The plan is in
[docs/weekly-pipeline.md](../../docs/weekly-pipeline.md#the-style-kit).

| Piece | Where |
|---|---|
| Image model, pinned settings, style prefix, negative prompt, LoRA | `style.json` → `image` |
| Palette (from the game's own colours) | `style.json` → `palette` |
| Frame (one shape, fits a phone) | `style.json` → `frame` |
| Finish: colour grade (LUT), grain, vignette | `style.json` → `finish`, plus `finish.cube` once made |
| Golden images (6–10 that define the look) | `golden/` |
| Character sheets (front, side, back) | `characters/` |
| Place plates (Dover's cliffs, Hut 6, the Channel, a harbour, a U-boat pen) | `places/` |

## Style rules

- A flat, limited-palette look, like 1940s wartime posters: bold shapes, 5–8 colours, paper texture.
- Faces stay small, in silhouette or seen from behind.
- No photorealism.
- One frame shape for everything: 720 × 1280 (9:16).
- German uniforms and flags stay generic, with no swastikas.
- No text anywhere in an image or clip. The game draws every word.

## Build it once, in this order

1. Choose the style; adjust `image.prefix` and `palette` until a test batch looks right.
2. Make the golden images and save them in `golden/`.
3. Train the LoRA on fal.ai on 20–30 matching images; put its URL in `image.lora.path`.
4. Draw the character sheets and place plates.
5. Export a colour grade from the golden images as `finish.cube`.
6. Make the 12 library clips listed in `content/library.json`: save each Flow download as
   `content/library/raw/<id>.mp4`, then run `npm run week:publish -- --library`.

Until step 3 is done, `npm run week:stills` runs on the prefix alone.

## Status (3 Dec 2026)

- Steps 1, 2 and 4 are done: the prefix in `style.json`, 8 golden images, 5 place plates and 5 character sheets.
- The 12 library stills are in `content/library/stills/`, and the stills for weeks 1 and 2 are made (gitignored, on the PC that made them).
- Not done yet: the LoRA (step 3), `finish.cube` (step 5) and the clips (step 6, in Flow).
- The prefix alone gets about 7 in 10 stills right on the first try. The misses are usually a busy unhinged scene the model reads wrongly. Reword the subject (for example "flashlight", not "torch") and try 3 seeds.
