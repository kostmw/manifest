# Manifest — free, browser-based TCG card scanner

> Working name: **Manifest** (an MTG keyword *and* the word for a list of what's in a shipment).
> Tagline: *Scan a stack, get a list.*

## Commands

Node comes from `.nvmrc`. One package at the repo root; Vite's root is `app/`.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run check` | Typecheck, unit tests, production build |
| `npm run e2e` | Playwright against a production build, with a fake camera and a 25-card index. `a11y.spec.ts` runs axe-core's WCAG 2.2 A/AA checks on every tab and sheet. `live.spec.ts` feeds the fake camera a generated video of fake cards (`--use-file-for-fake-video-capture`, written to `.cache/e2e-live/`) to test live scanning end to end |
| `npm run index:build` | Builds every game's index into `data/`: Magic from Scryfall's bulk data, Pokémon from TCGdex's API and Yu-Gi-Oh! from YGOPRODeck's (each saved as one snapshot a day, `.cache/bulk/tcgdex-<date>.json.gz` and `ygoprodeck-<date>.json.gz`). `--games mtg` builds one game and keeps the others already in `--out`. `--source file.jsonl` reads Magic from a local file, `--source pokemon=file.json` Pokémon and `--source yugioh=file.json` Yu-Gi-Oh! (snapshots, as `tests/fixtures/tcgdex-sample.json` and `ygoprodeck-sample.json`); with `--source` and no `--games`, only those games are built. Fingerprints need every card's picture: they are cached in `.cache/fingerprints/<game>.json` with each image's version, so only new or changed cards are downloaded (Magic's first build fetches ~110k images, about 1.5 hours at 20/s). `--fingerprints cache-only` never downloads (it still uses images in `--images dir`), `--fingerprints none` leaves them out (the e2e build does), `--images dir` keeps the downloaded images. Yu-Gi-Oh!'s build also makes the site's own card pictures (`scripts/pictures.ts`): kept in `.cache/pictures/yugioh` (`--pictures dir`), published in `<out>/pictures/yugioh/`; a card without one has no picture in the app |
| `npm run eval` | Recognition eval on the owner's real scans and a synthetic set (needs `index:build` first; the first run downloads ~320 Scryfall images to `.cache/eval/`). Report in `.cache/eval/report/index.html`. Flags: `--only real\|synthetic`, `--tag dfc`, `--limit 50`, `--regenerate`, `--names-only` (stop at the name, as M2 did: the baseline for printing work), `--set hires` (the 150 modern cards rendered from Scryfall's `large` scans at twice the resolution, closer to a full-size phone photo; downloads 150 more images), `--set phone` (152 cards, each rendered plain, viewed 30–55° off straight-on, and in dim light, at live-camera size: how people actually hold a phone; includes the Star Trek planets, borderless foil and tokens from the owner's first phone test), `--set phone-1080` (the same scenes at 1920×1080), `--set phone-flash` (the same 152 cards once each with a flashlight hotspot on the art, in a red deck box, soft close-up focus: the owner's M4 setup), `--set phone-redbox` (the same cards in a red box whose light tints them red, 60% with a flashlight hotspot), `--detect-size 480` (detect on a smaller copy than 640), `--lock true-set` (each card scanned into a batch locked to its own set), `--lock other-set` (to a set it isn't from: nothing may be auto-accepted) and `--game pokemon` (240 Pokémon printings sampled from the latest TCGdex snapshot by era, full art, Trainer, Energy and Japanese, rendered from TCGdex's `high.jpg` pictures into `.cache/eval/pokemon/`; `--set phone` works too; needs a Pokémon index with fingerprints) or `--game yugioh` (200 scans of real cards, listed in `tests/eval/yugioh-scans.json`, downloaded once from Yugipedia at one a second into `.cache/eval/yugipedia/`; `--set phone` too; needs a Yu-Gi-Oh! index with fingerprints) |

| `npm run speed` | The in-app speed test (Scan → gear → Debugging → Run speed test) in Chromium as a Pixel 7, with the CPU at 1×, 4× and 6× slower (`--cpu 4,6`, `--no-build`, `--executable`). Needs `data/` and Scryfall's image CDN. On Linux "4×" is a cgroup giving the browser a quarter of the machine's CPU time, workers included; Chrome's own throttling slows pages only, not workers, so elsewhere it barely moves the numbers. A guide between real phone runs |

`npx tsx tests/eval/testlog-to-fixtures.ts <log.json>` turns a phone's test log into real-scan fixtures (`--dry-run`, `--out dir`; see `tests/eval/TESTLOG.md`).

Set `MANIFEST_BASE` to build for a sub-path (GitHub Pages uses `/manifest/`; CI sets it).

## Mission

Build a free, privacy-respecting web app that scans physical trading cards with a phone or webcam (or from image files), identifies each card accurately, and outputs clean card lists as `.txt`, `.md`, or `.csv`. The lists are for pasting into AI chats and importing into sites like Moxfield, Archidekt, EDHREC, ManaBox, and Deckbox.

**Recognition quality is the product.** Every other feature exists to feed cards into the recognizer quickly and get its results out cleanly.

## Non-goals (for now)

- Not an inventory or collection manager: no prices, portfolio value, deck building, or trading.
- No user accounts, no backend server, and no paid APIs.
- No native app store builds. It's a PWA that can be installed with "Add to Home Screen."

## Hard constraints

1. **$0 to run.** It's a static site on GitHub Pages or Cloudflare Pages. Index files are built offline by scheduled GitHub Actions jobs, which are free for public repos.
2. **All recognition runs on the user's device**, in the browser (WASM/WebGPU/WebGL in Web Workers). Card images never leave the device.
3. **Works offline** once the game's index has been downloaded (Cache Storage / OPFS).
4. **Respect data-source terms** (see "Data sources & rules"). No hotlinking abuse, no rate-limit violations, and attribution is shown in the app.
5. **Keep each static asset ≤ 20 MB** so the site deploys on either Pages host. Shard large indexes.
6. HTTPS is required for camera access. Both Pages hosts provide it.

## Tech stack (default choices: change only with a stated reason)

| Concern | Choice |
|---|---|
| Build | Vite + TypeScript (strict) |
| UI | React + Tailwind (keep it simple and mobile-first) |
| PWA | `vite-plugin-pwa` (Workbox) |
| Workers | Web Workers + Comlink. **All** CV/OCR/ML runs off the main thread |
| Card detection / warp | Plain TypeScript in `vision/` (Canny at several thresholds → edge components → hull → line-fitted corners → homography). **Changed in M2:** OpenCV.js is ~3.75 MB gzipped for the half-dozen operations needed, and pure functions are easier to test and run unchanged in the Node eval. Revisit only if the eval shows detection needs it. **M3:** outlines tilted 15–70° are judged with the perspective taken out (`vision/perspective.ts`: true shape and tilt from the four corners and a phone camera's field of view), so a phone held at a steep angle still finds the card |
| OCR | Tesseract.js 7 (LSTM) with Tesseract's **fast** English model, vendored in `vendor/tessdata_fast/` (Apache-2.0; source commit in its README), on **tightly cropped, binarized** regions only (title line, collector line), behind `recognize/ocr.ts`'s `OcrEngine` so it can be swapped for PaddleOCR/ONNX later. Self-hosted under `ocr/<versions>-<model>/` (never a CDN), about 3 MB gzipped, fetched the first time the scanner opens and cached for offline use |
| Visual fingerprint | Two 64-bit DCT pHashes per printing, of the art box and of the whole card, at the scale of Scryfall's `small` images (`recognize/fingerprint.ts`; the index builder runs the same code). **M3:** no embeddings yet; MobileCLIP-S0 re-ranking stays optional, for when the eval shows hashes aren't enough |
| Fuzzy name match | SymSpell-style or trigram + Damerau-Levenshtein over the name dictionary |
| Storage | IndexedDB via Dexie (sessions/batches); Cache Storage/OPFS for index shards |
| Tests | Vitest (unit), Playwright (e2e), plus a custom recognition **eval harness** (see below) |
| Index build | Node/TS scripts in `scripts/`, run by GitHub Actions on a schedule (e.g., nightly) |

## Repository layout (target)

```
/app                 # the PWA (src/, public/)
  src/
    capture/         # camera, file import, frame stability
    vision/          # detect, rectify, quality gate (worker)
    recognize/       # OCR, hashing, embeddings, fusion (worker)
    games/           # game adapters: mtg/, pokemon/, yugioh/; index client
    search/          # manual search UI and name-search worker
    review/          # review queue UI
    session/         # batches, IndexedDB
    export/          # formatters (txt, md, csv variants)
/scripts             # offline index builders (Node)
/data                # generated index artifacts (gitignored; published by CI)
/tests
  fixtures/real-scans/   # labeled photos supplied by the owner
  eval/                  # eval harness + HTML failure report
/.github/workflows   # build-index.yml, deploy.yml
```

## Recognition pipeline (the core: spend most effort here)

### Stage 1: Detect and rectify
- Find card quadrilaterals (edges → contours → 4-point approximation with aspect ratio ≈ 63:88). Support **multiple cards per frame** (binder pages, table spreads).
- Perspective-warp each card to a canonical size (488×680, which matches Scryfall's `normal` images).
- Handle sleeves (inner border offset, glare), dark borders on dark backgrounds, and slight rotation. Detect upside-down cards and rotate 180°.

### Stage 2: Quality gate (reject before wasting compute)
- Blur score (variance of the Laplacian), glare/overexposure percentage, card fully in frame, minimum size.
- In live mode, wait for N consecutive stable frames before recognizing.
- If the gate fails, show a specific hint ("too much glare: tilt the card", "hold still").

### Stage 3: Identify (combine several independent signals)
Signals, each producing scored candidates:
- **A. Title OCR → name.** Crop the title bar, binarize, OCR with a restricted character set, then fuzzy-match against the name dictionary. Cheap, and works across reprints.
- **B. Collector line OCR → exact printing.** Modern MTG cards (roughly 2014 onward) print the set code + collector number at the bottom left. Parse it into (set, number) and look it up directly. This is the strongest single signal for the exact printing when it's legible.
- **C. Visual fingerprint → printing.** Hash the art box and compare against the precomputed index. Use it (a) to choose among printings once the name is known, and (b) as a **global fallback** when OCR fails (foreign-language cards, worn cards, full-art, old frames, showcase/borderless treatments).
- **D. (Optional) Embedding re-rank** with MobileCLIP when the top candidates are close.

**Fusion:** combine the signals into a single confidence score. If A is confident, restrict C/D to that name's printings (a small set, so it's fast and accurate). If B parses cleanly and agrees with A, accept immediately. Always keep the **top 5 candidates** with scores for the review UI.

### Stage 4: Decide
- Confidence ≥ the auto-accept threshold → add to the batch.
- Below the threshold → send to the **review queue** with the crop and candidates. Never silently drop a card.
- Thresholds are user-adjustable, with sensible defaults tuned by the eval harness.

### Stage 5: Dedupe in continuous mode
- Track the card currently in frame. A card that stays in view is counted **once**.
- Count a new card when the frame becomes empty or the fingerprint changes beyond a distance threshold.
- Two identical copies scanned back to back must count as two: require a frame-empty or card-removed event between them.

### Known hard cases (must have fixtures and tests)
Foils/glare · sleeved cards · double-faced cards (DFC/MDFC) · split, adventure, flip, and battle cards · basic lands (hundreds of printings with the same name) · borderless/showcase/full-art/extended-art · Secret Lair · tokens/emblems/art cards · non-English cards · pre-2014 frames (no collector line) · oversized cards · Pokémon reverse holos · Yu-Gi-Oh! rarity variants.

## Scanning modes (mass-scanning first)

1. **Live camera (primary).** Phone in a stand, cards slid under the camera one at a time.
   - Auto-capture on stable frame; beep + haptic on accept, a different tone for "needs review."
   - Large running counter, last 5 cards shown as thumbnails with one-tap undo.
   - Torch toggle, rear camera locked, capped resolution for speed.
   - Batch-level toggles: **lock to set(s)**, **everything is foil**, **language**, **condition**.
   - Target throughput: ≥ 1 card/second sustained on a mid-range phone.
2. **Multi-card photo.** One photo of a 3×3 binder page or a table spread, with all cards detected and identified.
3. **Bulk file import.** Drop in a folder of images (from a document scanner's auto-feeder, phone burst shots, etc.). Processed in a worker queue with progress, pause/resume, and a failures list. Must handle 1,000+ images without freezing the tab.
4. **Manual search fallback.** Autocomplete on name, then pick the printing.

## Review queue UX

- Side by side: the user's crop vs. the candidate image, with candidates ranked below.
- Keyboard and tap shortcuts: `1–5` pick a candidate, `Enter` accept, `X` discard, `F` toggle foil, `+/-` quantity, `S` search manually.
- "Apply to all similar" for repeated corrections (e.g., all basic lands → choose the set).

## Sessions and batches (light, not inventory)

- A batch has a name, an optional location tag ("Box 3 – Rares"), creation date, and settings.
- Stored in IndexedDB. Batches can be merged, renamed, and deleted.
- Full JSON backup/restore of all batches (so nothing is lost if the browser storage is cleared).

## Export formats

All exports aggregate duplicates (grouped by printing or by name, selectable). Each is available as copy to clipboard, download, and Web Share on mobile.

| Format | Example line / notes |
|---|---|
| **Plain list** (`.txt`) | `1 Sol Ring`: works almost everywhere, including EDHREC's card clipboard and AI chats. Use the front-face name for DFCs |
| **Detailed list** (`.txt`, Moxfield/Arena style) | `1 Sol Ring (CMM) 410`, with ` *F*` for foil and ` *E*` for etched foil |
| **Markdown** (`.md`, for AI chats) | Title, batch metadata, totals (cards, unique), a table `Qty \| Name \| Set \| # \| Finish \| Lang`, then a fenced plain-list block ready to paste. Optional columns: type line, color identity, mana value (from the index; makes AI deck help much better) |
| **Moxfield collection CSV** | Verify column headers against a real Moxfield export before shipping |
| **ManaBox CSV**, **Deckbox CSV**, **Archidekt collection CSV** | Same: verify each against a real export/import before marking done |
| **Archidekt deck list** (`.txt`) | `1x Sol Ring (cmm) 410 *F*`, Archidekt's own deck text export: lowercase set, full `A // B` names, `*E*` for etched. Archidekt's deck importer takes only pasted text or a `.txt` upload, never a CSV. The CSV goes to its separate collection importer |

Export formatters are pure functions with snapshot tests.

**Verification status.** Column names and value spellings are tested against real exports in `tests/fixtures/formats/` (see its README). Nobody has yet imported Manifest's own files into these sites, because that needs logged-in accounts. Treat a format as done only once its box is ticked:

| Format | Matches real export | Imported into the site |
|---|---|---|
| Moxfield collection CSV | ✅ | ☐ |
| Detailed list into Moxfield | ✅ `*F*`/`*E*` markers. Front-face names for DFCs are unconfirmed: a real export wrote one flip card as `A / B` | ☐ |
| ManaBox CSV | ✅ the 18-column form seen in 2026 | ☐ |
| Deckbox CSV | ✅ the base 19 columns | ☐ |
| Archidekt collection CSV | ✅ | ☐ For Collection → Import only, with the columns set by hand (no preset for its own layout). The deck importer rejects it, which the first real test confirmed (2026-11-09) |
| Archidekt deck list | ✅ Archidekt's own deck text export | ✅ In Archidekt's sandbox importer (no login), 11 cards were all found: foil, etched, double-faced, split, adventure, token, The List. Archidekt's export of the result matched Manifest's lines exactly (2026-11-09) |

Known limits, all noted in the export UI: Deckbox has no etched finish, and its strict importer may reject some set names (token sets use Deckbox-only codes). Grouping a CSV by name leaves printing columns empty, and these sites' handling of that is unconfirmed.

## Data sources & rules

**MTG: Scryfall**
- Use **bulk data** (`/bulk-data`) for indexes, never per-card API calls at scale. The listing now offers gzipped JSONL (`jsonl_download_uri`). The index uses `default_cards` (English, or the printed language when there is no English) and leaves out `digital` cards, which can't be scanned. Non-English printings will need `all_cards`: not done in M3 (the collector line's language code is parsed, but not yet used). Send a descriptive `User-Agent` and `Accept` header. Respect the documented rate limits (50–100 ms between API calls; `/cards/*` search-style endpoints are capped lower). Never ignore HTTP 429.
- Scryfall requires that software adds value and doesn't just repackage their data. Show "Card data © Scryfall" attribution in the app.
- Card images for building hashes come from Scryfall's image CDN, downloaded by CI **incrementally** (cache by Scryfall ID; only fetch new or changed cards). **Never commit raw images to git.** Implemented in M3: `scripts/fingerprints.ts` fetches `small` images through `scripts/politeFetch.ts` (requests start ≥ 50 ms apart, 6 in flight, 429/5xx pause everything and honour Retry-After). `build-index.yml` keeps `.cache/fingerprints` in the Actions cache; the deploy's fallback build uses that cache without downloading.
- At runtime, thumbnails may be loaded from Scryfall image URLs for the review UI.

**Pokémon: TCGdex** (chosen by the owner on 2026-12-12, over pokemontcg.io)
- TCGdex's card database is an open GitHub repository (MIT), needs no API key and covers more than ten languages. The owner wants **Japanese and Korean** cards as well as English. pokemontcg.io is English only and needs a key for 20,000 requests a day.
- TCGdex publishes no rate limit and no image terms; its FAQ asks only that answers be cached rather than fetched again and again (checked 2026-12-12). So the builder (`scripts/games/pokemon.ts`) reads lists, not cards: per language the set list, each set, the category and rarity lists (`/v2/<lang>/categories/<name>` and so on name every card of that kind), and every card's variants in one GraphQL query (`{ cards @locale(lang: "ja") { id variants { … } } }`; REST's `/variants/<name>` lists come back empty, and GraphQL's pagination is broken, so the query asks for all at once, 2.6 MB for English). That is about 550 requests a build instead of one per card, at most 10 a second, kept as one snapshot a day (about 0.75 MB gzipped). Pokémon TCG Pocket's sets (series `tcgp`) are left out: they exist only in an app. Fingerprint pictures are `assets.tcgdex.net/<lang>/<serie>/<set>/<number>/low.jpg` (245×337), 10 a second, each fetched once (they carry no version). The index stores the `high.webp` picture (600×825); lists show `low.webp`.
- Printings: id `<lang>-<TCGdex id>` (a Japanese set and its Korean release share TCGdex ids), set = the printed code (`tcgOnline`, "SVI") or TCGdex's id where there is none (older English sets; Japanese and Korean sets, whose ids are their codes), lower case. Finishes `normal`, `holo`, `reverse` from the variant lists; "everything is foil" means reverse holo, since a holo card is holo by nature. `attrs`: category (Pokemon, Trainer, Energy; Japanese and Korean names mapped), rarity, set size (`total`), series.
- The owner imports Pokémon lists into no site, so exports are a plain list, the Pokémon TCG Live deck text, Markdown and a plain CSV. There are no site CSVs to check against real exports.

**Yu-Gi-Oh!: YGOPRODeck**
- The rate limit is 20 requests/second, and going over it means a **1-hour block**. Images must be downloaded and re-hosted, not hotlinked. Build indexes offline only.
- The builder (`scripts/games/yugioh.ts`) makes two requests a build, `cardinfo.php` (every card in one answer, about 40 MB) and `cardsets.php` (set names and dates), kept as one slim snapshot a day. Pictures are `images.ygoprodeck.com/images/cards_small/<id>.jpg` (268×391), 10 a second, each fetched once: it gives the fingerprint and the site's own copy (240 px wide WebP, about 12 KB, 180 MB in all; `Printing.image` is its path under `data/`, turned into a URL by `pictureUrl` in `games/registry.ts`). In CI both live in the Actions cache (`fingerprints-v1-`, `pictures-v1-`). If the caches are lost, the next nightly build downloads all 14,334 pictures again, about 25 minutes.
- Requests carry a plain `User-Agent` without the owner's name or repository.
- The pictures are clean drawings of the card, not scans: they show no set code, and YGOPRODeck doesn't say which artwork a printing has. So a name's printings share all its artworks' fingerprints (`GameIndex.artworksByName`, below), and all show its first picture.
- Printings: id `<passcode>-<printed code>` (`-2` when two sets print the same code, as the 25th Anniversary reprints do), set = the code before the hyphen, number = the rest ("EN001"), `code` = the whole as printed. Finishes are rarities, one printing carrying every rarity its code comes in. Only cards with a TCG set, by their English names and codes (and 456 Portuguese tournament-pack printings); a code that isn't SET-NUMBER is left out (13 of them). A rarity YGOPRODeck doesn't name properly is "Rarity not listed".
- The eval's photos come from Yugipedia's scans of real cards, because YGOPRODeck's pictures have no set code. They are used for the eval only: at most one request a second, never committed, never shipped.

**Game adapter interface:** each game implements `buildIndex()`, `nameDictionary`, `regions` (title box, collector box, art box in canonical coordinates), `parseCollectorLine()`, and `formatExportLine()`. MTG ships first. Don't let MTG-specific assumptions leak into shared code.

The adapter is split in two. `buildIndex()` is in `scripts/games/`, because it needs Node and must stay out of the client bundle. The rest is in `app/src/games/adapter.ts`, and the generic index client serves `nameDictionary` for every game. `regions` joined the client interface in M2 (`CardRegions`: canonical `size`, printed `border` width as a share of card width, a `title` search band with line height and expected centre, and `collector` and `art` boxes). M3 added `parseCollectorLine(lines)` (OCR text of the collector line's rows → `CollectorReading`: numbers, set codes, language, set size, and whether the numbers are only loose guesses), `matchCollector(reading, printing)` (how a reading fits a printing, knowing how promos and The List print another set's code), `printingPrior(printing)` (a small tie-breaker against promos and List reprints), a `collector` search band (`CollectorRegion`: box, line height, max lines), and `outlines` (where a detected outline may really lie on the card: the frame line on a dark mat, a sleeve's edge). M4 added `defaultFinish(printing, foil)` (the finish a scanned card is added with) and `isFoil(finish)`. M7's groundwork added `dataSource` (name and URL, credited in the footer, search and speed test), `foilLabel` (what the game calls the finish "everything is foil" asks for: Magic's "Foil"; the UI's foil wording and totals come from it and `isFoil`, never from the code `nonfoil`), `thumbnailUrl(image)` (a lighter list picture; Scryfall's `small`), and OCR characters per region (`title.characters`, `collector.characters`, `collector.numberCharacters`; Magic keeps the defaults in `recognize/ocr.ts`). Export formats take the game's own notes. Recognition reads printings through the game-generic `games/catalog.ts` (`Catalog` over an `IndexSource`: fetch + Cache Storage in the worker, files on disk in the eval).

**Legal:** footer notice that this is unofficial fan content and not affiliated with Wizards of the Coast, The Pokémon Company, or Konami, plus data-source attributions.

## Index artifacts (generated by `scripts/`, published with the site)

- `names.<game>.json`: unique card names, each DFC face mapped to its full name (`faces`), and names printed on a card in place of its own mapped to it (`aliases`: Scryfall `flavor_name` and `printed_name`, e.g. Universes Beyond and Godzilla-series cards, renamed Secret Lairs, and non-English printings that have no English one). Manual search and OCR both use all three.
- `printings.<game>.<shard>.json`: id, name, set, collector number, finishes, language, image URL, and the minimal fields needed for exports.
- `hashes.<game>.<shard>.bin`: one 16-byte fingerprint per printing, **row for row in the order of the printings shard of the same number**, so no ids are stored (`games/hashShard.ts`). A 20-byte header holds the fingerprint version and the first 8 bytes of that printings shard's sha256, so a mismatched pair is ignored rather than misread. A row of zeros is a printing without an image. With `artworksByName` in the game's manifest entry (Yu-Gi-Oh!), a row is one of the name's artworks instead, and `games/catalog.ts` compares every printing of the name with all of them. About 1.8 MB for all of MTG; a name lookup needs one ~7 KB shard, a title-less search all of them (loaded in the background when the scanner starts). The manifest's `fingerprint` field names the algorithm version; an app with another version ignores the hashes and recognizes by text alone.
- `collectors.<game>.json`: set code → printed collector number (digits, no leading zeros) → index into `names`, for cards from 2014-07 on (older cards print no set code). About 0.84 MB, 0.32 MB gzipped. Lets a collector line name a card on its own.
- `sets.<game>.json` (M4): every set's code, name, earliest release date and printing count, newest first (`games/sets.ts`), for locking a batch to sets by name. About 88 KB, 14 KB gzipped. An index without it makes the app ask for typed set codes.
- `pictures/<game>/<id>.webp` (Yu-Gi-Oh!): the site's own card pictures. Not in the manifest and not kept for offline use: without a connection the review shows the scan alone.
- `manifest.json`: versions, shard list, byte sizes, build date. The app checks it and downloads only changed shards.
- Sharding keeps each file ≤ 20 MB, and the build fails rather than exceed it. Lazy-load and cache.
- Printings are sharded by a hash of the card name (`games/shard.ts`), into 256 shards for Magic (M6; 64 before) and 64 for Pokémon and Yu-Gi-Oh!, so choosing a name downloads one shard of about 0.18 MB, or about 30 KB gzipped. Changing the hash needs a manifest schema bump.
- Builds are deterministic. File names stay the same, and the app requests `?v=<sha256>` from the manifest, so unchanged shards stay cached.
- A build holds every game, but a device keeps only the games it has batches for (M7: `BuildDeps.games`, `session/batches.ts` `gamesInUse`). A first batch of another game starts its download; a game whose last batch is deleted is cleaned out at the next update. "Ready offline" means ready for those games.
- `build-index.yml` publishes the index as a workflow artifact each night and then starts `deploy.yml`, which downloads it. If there is no artifact, the deploy builds the index itself. A deploy can't go out without card data.

## Accuracy, testing, and the eval harness (non-negotiable)

- `tests/fixtures/real-scans/` holds labeled real photos supplied by the owner. Labels live in `labels.json` (filename → game, Scryfall/printing id, foil, and sleeved/lighting notes); the format is in that folder's README. A phone test's log (see docs/HISTORY.md → M4 → Test log) adds the scans the owner corrected there as padded card crops, tagged `testlog` and `cropped`: they test recognition, not detection.
- Until there are real scans, the eval also runs a **synthetic set**: 320 printings sampled (stratified, deterministic) from the bulk file, their Scryfall `normal` images composited onto procedural backgrounds with perspective, rotation (incl. upside-down and sideways), lighting, glare, sleeve sheen, blur, noise and JPEG compression (`tests/eval/synthesize.ts`). Images are cached in `.cache/eval/`, never committed. Synthetic numbers are optimistic (the source images are the index's own scans); real scans decide. The `phone` set (`--set phone`) re-renders a subset with a real 3D tilt (pinhole camera, phone field of view), dim light (dark, or brightened and noisy as a phone camera does it) and foil sheen.
- `npm run eval` runs the full pipeline on the fixtures and reports:
  - top-1 **name** accuracy, top-1 **printing** accuracy, and top-5 accuracy
  - auto-accept precision (how often an auto-accepted card is wrong; this must be very low)
  - review-queue rate and median/95th-percentile latency per card
  - an **HTML failure gallery** (crop, expected, predicted, signal scores)
- Results are broken down by hard-case tag (foil, sleeved, DFC, basic land, non-English, old frame).
- **Any change to recognition code must include before/after eval numbers in the commit or PR description.** Don't claim an accuracy improvement without them.
- Goals (well-lit, unsleeved, English, modern MTG): ≥ 98% top-1 name, ≥ 95% top-1 printing, ≤ 0.5% wrong auto-accepts, < 500 ms/card on a mid-range phone.

## Milestones

- **M0: Skeleton.** Vite/React/TS app, PWA shell, camera permission + live preview, deployed to Pages by CI.
- **M1: MTG data + output end to end.** Scryfall bulk → name dictionary + printings shards. Manual search adds cards to a batch, and every export format works. (Proves the output side before any CV.)
- **M2: Single-card recognition.** Detect, rectify, quality gate, title OCR → fuzzy name. Eval harness running.
- **M3: Exact printing.** Collector-line OCR + perceptual hash index + fusion + top-5 candidates.
- **M4: Mass scanning.** Continuous live mode with dedupe, audio/haptics, review queue, batches, JSON backup.
- **M5: Bulk import + multi-card photos.** Worker queue, 1,000+ images, binder-page detection.
- **M6: Hardening.** Offline mode, incremental index updates, threshold tuning from eval, accessibility, low-end device performance.
- **M7: Pokémon adapter.** **M8: Yu-Gi-Oh! adapter.**

## Status

Every milestone, M0 to M8, is merged and live. Three documents carry the rest:

- [docs/WHERE-WE-LEFT-OFF.md](docs/WHERE-WE-LEFT-OFF.md): what is finished, the current numbers, what to do first, and decisions already made. **Read it first.**
- [docs/KNOWN-GAPS.md](docs/KNOWN-GAPS.md): what doesn't work, why, and ideas.
- [docs/HISTORY.md](docs/HISTORY.md): every milestone and phone-test round, with before and after numbers. This is where the Status section's long entries went. **Search it before changing recognition, live counting or detection:** most obvious ideas were tried, and the reason they stayed or went is there.

After a break of more than a few weeks, run the `Build index` workflow **before** merging anything ([docs/RUNNING-IT.md](docs/RUNNING-IT.md#coming-back-after-a-long-break)).

**Baseline to compare with** (0 wrong auto-adds at 0.9 in every set; HISTORY.md has the breakdowns):

| Set | Name | Printing | Auto-added |
|---|---|---|---|
| Magic standard (320) | 93.4% | 75.9% | 44.7% |
| Magic `--lock true-set` (320) | 94.7% | 93.1% | 71.6% |
| Magic `--set phone` (459) | 89.5% | 76.3% | 42.0% |
| Magic `--set phone-flash` (153) | 90.2% | 69.9% | 34.6% |
| Magic `--set phone-redbox` (153) | 94.8% | 81.7% | 55.6% |
| Magic `--set hires` (150) | 97.3% | 76.7% | 47.3% |
| Pokémon standard, `--lang own` (240) | 76.2% | 70.8% | 39.6% |
| Pokémon `--set phone`, `--lang own` (300) | 68.3% | 63.3% | 33.0% |
| Yu-Gi-Oh! standard (200) | 81.5% | 63.0% | 44.5% |
| Yu-Gi-Oh! `--lock true-set` (200) | 83.5% | 79.5% | 59.5% |
| Yu-Gi-Oh! `--set phone` (306) | 78.4% | 58.5% | 28.1% |

**Tried and settled.** Reopen one of these only with new evidence, such as real debug logs:

- Auto-accept stays at 0.9, judged on the exact printing. At 0.85 the `phone` set adds a wrong card.
- The wide title band and the cleaned title line are rescue readings, never the first one: that cost the standard set about 2 points of names (round 5).
- The collector band stops at the card's bottom edge. Going past it picked up background (round 5).
- Live frames are watched at 480 px and read at 640. Reading from the 480 px outline added a wrong promo twin (M4, PR #6).
- "Is the card still there?" stays at 44 bits. Tighter, foils under a flashlight are counted again and again (rounds 6 and 9).
- An identical copy counts only once the empty surface showed, or with **+1**. A hand reaching over a lit card looks like a new one (round 11).
- Promo and List twins are never told apart, only shown side by side (M3).

**Not checked on a phone yet** (round 12 stopped after a short run on 2026-11-30): round 11's fixes, photo import and binder pages (M5), offline use and the speed test (M6), the design pass, tap feedback, Pokémon (M7) and Yu-Gi-Oh! (M8). [docs/PHONE-TEST.md](docs/PHONE-TEST.md) is the checklist.

## Working agreements for Claude Code

- Work milestone by milestone. At the start of each milestone, post a short plan; at the end, summarize what works, what doesn't, and the eval numbers.
- Keep the main thread free: CV/OCR/ML only in workers. Profile on a throttled mobile CPU in DevTools.
- Ask before adding any client dependency larger than ~1 MB gzipped, or any paid or keyed service.
- No secrets in the client bundle. No card images in git.
- Prefer small, pure, tested functions in `recognize/` and `export/`.
- When unsure about an external format (CSV headers, import syntax), find or ask for a real sample instead of guessing, and put it in `tests/fixtures/formats/`.
- Update this file when an architectural decision changes.
- When a piece of work ends, add its entry to `docs/HISTORY.md` and bring `docs/WHERE-WE-LEFT-OFF.md`, `docs/KNOWN-GAPS.md` and the Status section above up to date. Keep Status short: this file is read at the start of every session.
