# How it works

A tour for someone who hasn't seen the code, or has forgotten it. The full specification is in [CLAUDE.md](../CLAUDE.md), and the measurements behind each choice are in [the history](HISTORY.md).

## The big picture

```mermaid
flowchart LR
  subgraph github [GitHub Actions, every night]
    S[Scryfall, TCGdex, YGOPRODeck] --> B[build-index.yml<br>names, printings, fingerprints]
    B --> D[deploy.yml<br>tests, builds the site]
  end
  D --> P[GitHub Pages<br>app + card data]
  subgraph device [The user's browser]
    P --> C[Card data, kept offline]
    CAM[Camera or photos] --> W[Recognition worker]
    C --> W
    W -->|sure| BA[Batch]
    W -->|unsure| R[Review queue]
    R --> BA
    BA --> E[Lists: txt, md, csv]
  end
```

There is no server. GitHub builds the card data and publishes a static site, and everything else happens on the user's device.

## From picture to card

The same code runs in the browser's worker and in the tests, starting at `recognizeFrame` in `app/src/recognize/pipeline.ts`.

1. **Find the card** (`vision/detect.ts`): edges, then a four-cornered outline with a card's shape. Photos may hold several cards (`vision/multiCard.ts`).
2. **Straighten it** (`vision/rectify.ts`) to 488×680 pixels (488×711 for Yu-Gi-Oh!'s narrower cards), and **check it** (`vision/quality.ts`): blur, glare, light, size. Live mode waits for a good frame and says what to change.
3. **Read the name** (`recognize/titleCrop.ts`, `titleMatch.ts`): cut out the title line, read it with Tesseract, and match it against every card name, allowing for misread letters.
4. **Find the printing** (`recognize/identify.ts`) by combining three things:
   - the name;
   - the **collector line** (set code and number): in the bottom corner for Magic and Pokémon, and under the picture for Yu-Gi-Oh!, as in `LOB-EN001`;
   - a **visual fingerprint**: 128 bits that describe the artwork, compared with the fingerprint of every printing.
5. **Decide:** at 0.9 confidence or more in the exact printing it is added. Anything less waits in Review with up to five candidates. Nothing is dropped.

Live mode adds one more job: counting each card once (`recognize/liveSession.ts`, `liveScanner.ts`). It remembers what the last card looks like, and counts a new one when the picture changes or the card has clearly been taken away. Most of its rules come from real phone tests with a flashlight and foils.

## Where things are

| Folder | What's in it |
|---|---|
| `app/src/capture/` | The Scan tab: camera, photo import, scanner settings |
| `app/src/vision/` | Finding and straightening cards. Plain TypeScript, no libraries |
| `app/src/recognize/` | Reading and matching, live counting, and the worker that runs it all |
| `app/src/games/` | One folder per game (its adapter), and the card data client |
| `app/src/review/` | The Review tab |
| `app/src/session/` | Batches, reviews, backups and the debug log, in IndexedDB |
| `app/src/search/` | Search by name |
| `app/src/export/` | List formats shared by the games |
| `app/src/ui/` | Shared interface parts, offline status, updates |
| `scripts/` | Builds the card data (Node, never shipped to the browser) |
| `tests/e2e/` | Browser tests, including a fake camera that plays a video of fake cards |
| `tests/eval/` | Accuracy tests, live replay of debug logs |

## The card data

`npm run index:build` writes these to `data/`, for each game. Sizes are from the build of 2026-12-28.

| File | Holds | Magic | Pokémon | Yu-Gi-Oh! |
|---|---|---|---|---|
| `names` | Every card name | 38,090 names, 1.2 MB | 8,550 names, 0.2 MB | 14,178 names, 0.3 MB |
| `printings` (256 or 64 parts) | Every printing | 111,154, 45.7 MB | 35,039, 11.1 MB | 38,830, 13.6 MB |
| `hashes` (same parts) | Fingerprints | 110,992, 1.8 MB | 23,814, 0.6 MB | 14,334, 0.6 MB, one per artwork |
| `collectors` | Set and number to name | 0.9 MB | 0.4 MB | 0.4 MB |
| `sets` | Set names and dates | small | small | small |
| `pictures` | Card pictures, small WebP files | from Scryfall | from TCGdex | 14,178 files, about 180 MB |
| `manifest.json` | Every file's size and checksum | shared | shared | shared |

Only Yu-Gi-Oh! has its pictures on our own site, because YGOPRODeck asks for that. They are loaded when a card is shown, and aren't in the manifest or kept offline.

Yu-Gi-Oh! differs in two more ways. A card's rarities are its finishes (`rarityFinishes`). And the fingerprints belong to a card's artworks, not its printings, because the data doesn't say which printing has which (`artworksByName`).

All of Magic is about 10 MB to download once compressed. A device keeps only the games it has batches for, checks for a new build a few times a day, downloads only the files that changed, and switches to the new build once all of it has arrived (`games/indexBuilds.ts`).

## What is stored on the device

- **IndexedDB `manifest`** (`session/db.ts`): batches, cards, reviews with their pictures, import progress, the debug log.
- **Cache Storage**: card data (`manifest-index-v1`), and the app and text reader (the service worker's precache).
- **localStorage**: small settings, such as the last tab and the sound.

A Home Screen app on an iPhone has its own storage, separate from Safari's.

## Adding a game

Everything specific to a game sits behind one interface, `GameAdapter` in `app/src/games/adapter.ts`. Pokémon is the example to copy. Yu-Gi-Oh! shows what to do when rarities matter, when the set code stands somewhere unusual, or when the pictures must be re-hosted (`scripts/pictures.ts`).

1. Add the game's id to `GameId` in `games/types.ts`. The type checker then lists the places that need it.
2. Write the index builder in `scripts/games/<game>.ts` and add it to `scripts/build-index.ts`. Respect the source's rate limits and picture rules.
3. Write the adapter in `app/src/games/<game>/`: where the title, collector line and artwork are on the card, how to parse the collector line, finishes, languages and exports. Register it in `games/registry.ts`.
4. Give it a mark in `session/NewBatch.tsx`, and list its limits in [Known gaps](KNOWN-GAPS.md).
5. Add an eval set to `tests/eval/`, as `pokemonCards.ts` and `yugiohCards.ts` do, and tune against it. Then check that the other games' results haven't changed.
6. Try it with real cards.

## Rules worth remembering

- **Measure recognition changes.** Any change to recognition needs eval numbers from before and after, and no set may gain a wrong auto-add.
- **Never commit card pictures.** They belong to their publishers. Magic's and Pokémon's stay at their source, and Yu-Gi-Oh!'s small copies are made by the nightly build and live only in its cache and on the site.
- **Keep every file under 20 MB.** The build fails otherwise.
- **Never change `games/shard.ts`'s hash** without raising the manifest's schema version. The app and the builder have to agree on it.
