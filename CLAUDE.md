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

- `tests/fixtures/real-scans/` holds labeled real photos supplied by the owner. Labels live in `labels.json` (filename → game, Scryfall/printing id, foil, and sleeved/lighting notes); the format is in that folder's README. A phone test's log (see Status → M4 → Test log) adds the scans the owner corrected there as padded card crops, tagged `testlog` and `cropped`: they test recognition, not detection.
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

- **M0, M1: done.** Verified again at the start of M2: build, unit and e2e tests, real index build, manual search → batch → every export format.
- **M2: done (2026-11-09).** Single-card recognition works from the Scan tab: live camera (auto-reads a card once it has been steady for 3 frames, and not again until it leaves) and single photos.
  - **Pipeline** (`app/src/recognize/pipeline.ts`, the same code in the worker and the eval): detect (`vision/detect.ts`) → rectify to 488×680 (`vision/rectify.ts`) → quality gate (`vision/quality.ts`: card size, in frame, Laplacian sharpness of the title band, glare share, brightness, each with a hint) → find the title line inside a search band and binarize it (`recognize/titleCrop.ts`) → Tesseract (single-line mode, title character whitelist, dictionaries off) → OCR-tolerant name match (`recognize/titleMatch.ts`: semi-global alignment where junk around the name costs 0.3/char and spaces 0.3; short readings also checked against every name of similar length; confidence = similarity × lead over the best *differently-spelt* name; names ≤ 3 letters capped below auto-accept). Poor readings retry with two other renderings (contrast-stretched grey, strict threshold), then upside down, then the next detected quad; a fallback only wins with confidence ≥ 0.5.
  - **Decide:** auto-accept at confidence ≥ 0.9 and quality OK, else review (top 5 names shown). In M2 the UI always lets the user confirm and pick the printing; M4 adds true auto-add. Live mode never reads a frame that fails the gate; photos are read anyway but never auto-accepted.
  - **Eval (synthetic set, fast model, 2026-11-09):** all 320: detected 99.4%, located correctly 79.4%, top-1 name 80.3%, top-5 80.6%, auto-accepted 59.1%, wrong auto-accepts 0 (100% precision), p50/p95 115/297 ms in Node on an M-series Mac. Goal subset (modern frame, clean): top-1 98.9%, auto-accepted 78.0%, 0 wrong. By tag (top-1): frame-2003 96.7%, dfc 90%, sleeved 81.8%, upside-down 80%, glare 78.6%, showcase 73.3%, dark-background 72.2%, token 70%, low-light 69.6%, basic-land 53.3%, old-frame 53.3%, non-English 46.7%, blur 25.9%. Threshold sweep: 0 wrong at ≥ 0.9, 1 wrong at 0.8–0.85, 4 at ≤ 0.75, so **keep auto-accept at 0.9**. No real scans yet: **these numbers are not the product's accuracy until the owner's photos confirm them.** Printing accuracy is M3.
  - **OCR model choice:** the standard `4.0.0_best_int` model (2.95 MB gzipped) scored the same on the eval (top-1 79.7%, top-5 81.3%, 0 wrong at 0.9, 1 wrong at ≤ 0.85) and was slower (p50/p95 127/391 ms), so M2 ships the fast one (1.97 MB). It isn't on npm, hence the vendored copy. To compare models: `npm run eval -- --ocr-model <dir with eng.traineddata.gz>`.
  - **Known gaps for M3 and later:** (1) black border on a dark mat: detection usually stops at the frame line, and the dark-border expansion only fixes ~1 in 5 (located 18.5%); title OCR copes via its search band, but the collector line and art hash in M3 need the real edge or their own search bands. (2) Sleeves: detection lands on the sleeve edge (located 63.6%); same caveat. (3) Old frames (white shadowed text on textured bars) and blur are the weakest OCR cases. (4) Non-English cards only match through `printed_name` aliases, and only Latin-script ones with English OCR; `all_cards` is M3. (5) Split, flip and battle cards whose title isn't across the top aren't handled. (6) Latency is Node-on-desktop; nobody has profiled a mid-range phone yet. (7) The live path is covered by unit tests and a no-card e2e only: Chromium's fake camera can't show a card.
  - **Dependencies added:** `tesseract.js` for the client: the engine plus the vendored fast English model, about 3 MB gzipped in all (1.06 MB WASM core, 1.97 MB model, 0.07 MB JS). That's over the 1 MB guideline because the engine alone is 1.06 MB gzipped and title OCR is the core of M2; it loads only when the scanner starts, is self-hosted and is cached for offline use. Approved by the owner on 2026-11-09, as was the switch to the fast model. `jpeg-js` + `pngjs` are dev-only, for the eval.
- **M3: done (2026-11-09).** Exact printing from photos and the live camera: the Scan tab shows the best printing with its reasons ("collector number and set match, artwork matches") and up to four more, each with Add buttons; every printing of any candidate name is one tap away.
  - **Pipeline** (`recognize/identify.ts`, after M2's title stage, same code in the worker and the eval): (1) fingerprint the card from the frame under three registration guesses: the detected outline, the frame line on a dark mat, a sleeve's edge (`regions.outlines`, measured on the eval), turned over too when the title couldn't say which way up; (2) load the printings of the title's names (only the top one when the title is ≥ 0.9 sure) with their fingerprints; (3) when the title is unsure or no printing's art matches, search all ~111k fingerprints (~14 ms) and add the nearest names; (4) warp the collector band straight from the frame at 4× (`recognize/collectorCrop.ts`), find the bottom two text lines, binarize, blank everything after the first wide gap, OCR with a collector character set, re-read a number line digits-only if no number came out, parse (`games/mtg/collector.ts`); (5) look set + number up in `collectors.mtg.json` to name a card on its own; (6) score every printing: 2 × title similarity + 1.5 × hash evidence (sigmoid of distance, about 1 for ≤ 12 of 128 bits, -0.3 for clearly different art) + 1.2 × collector match (+1 number, +0.6 set, negative when contradicted; loose digit guesses count half) + a -0.1 prior for promos and The List. A collector match gets no credit for a printing whose art clearly contradicts it when another printing's art matches.
  - **Confidence and decision:** confidence = name confidence × printing confidence. Name: title confidence, collector set + number (0.9, only when that printing's art doesn't contradict it), unambiguous art match (0.85), combined as independent. Printing: softmax among the name's printings over hash distance and collector evidence, so look-alike printings split the share and only the collector line can settle them. Auto-accept stays at **0.9** and is now judged on the **exact printing**; the sweep shows 0 wrong down to 0.8 and 3 wrong at 0.75. `Recognition`/`ScanResult` carry `names`, `printings` (per-signal scores), `nameConfidence`, `confidence`, `collector`.
  - **Eval (2026-11-09, full fingerprint index, fast OCR model, Node on an M-series Mac).** Standard synthetic set, all 320: top-1 name **91.9%** (M2 80.3%), top-5 name 92.8%, top-1 printing **74.1%**, top-1 printing or its promo/List twin 86.3%, top-5 printing 91.3%, auto-accepted 38.8% with **0 wrong** (exact printing), p50/p95 205/420 ms. Goal subset (modern, clean, 91): name 98.9%, printing 72.5%, printing-or-twin 93.4%, top-5 printing 96.7%, auto-accepted 44.0%, 0 wrong. Name confidence ≥ 0.9 on 71.9% of cards with 0 wrong names (M2 auto-accepted 59.1% on the name). High-resolution set (`--set hires`: the 150 modern cards from `large` scans at 2×): name 95.3%, printing 74.7%, printing-or-twin 90.7%, top-5 printing 94.7%, auto-accepted 42.7%, 0 wrong. By tag, standard set, top-1 printing: token 100%, frame-2003 86.7%, dfc 85%, clean 77.3%, old-frame 73.3%, showcase 73.3%, modern 72%, upside-down 71.4%, other-layout 70%, sleeved 67.3%, basic-land 66.7%, glare 66.7%, dark-background 63%, low-light 60.9%, blur 55.6%, non-English 53.3%. Collector line, standard / hires: number read right 44% / 61%, set right 32% / 54% (+13% look-alike), both 20% / 41%. Latency by stage (p50/p95 ms): detect 59/88, title OCR 31/208, fingerprints 5/9, global search 14/23 (half the cards), collector 50/147. `--names-only` reproduces M2's numbers exactly, as the baseline. **Synthetic numbers again: real scans decide.** The art hash is optimistic here (the photos are rendered from the index's own scans) and the collector line pessimistic (its text is resampled from 7-pixel originals).
  - **Where printing errors come from** (high-res set, 39 errors in 150): 26 are promo/List twins (`ltr` 166 vs `pltr` 166s, `war` 137 vs `plst` WAR-137: same art and collector text, told apart only by a prerelease stamp, a foil ★ that OCR can't separate from •, or The List's symbol), 8 wrong names, 7 other printings. Twins are kept out of auto-accept and shown side by side. The synthetic set samples printings uniformly, so promos are far commoner in it than in a real collection.
  - **Known gaps for M4 and later:** (1) twins, above; detecting the stamp or the ★ would need its own detector. (2) Same-art reprints in different sets need the collector line, which reads on well under half of standard-set cards; whether real photos do better is the first thing to check once the owner's scans exist. (3) Cards detected wrongly (art box or text box taken for the card: 9 of 318 detections, ~3%) have no usable fingerprint; when the title doesn't read either, the other outline is now identified too (see the phone-test fixes). (4) Pre-2003 cards have no collector number, so printing rests on the art (and the card hash's border colour). (5) Non-English: the collector line's language is parsed but unused; `all_cards` isn't indexed. (6) Live mode still uses 1280×720 frames by default; `?camera=1080` (remembered) switches to 1080p for phone tests, which helps the collector line at some cost per frame. (7) Latency is Node on desktop; the collector line roughly doubled per-card time. (8) Loading the full fingerprint table (1.8 MB) starts when the scanner opens; a title-less card scanned before it arrives waits for it.
  - **Data:** the scanner now downloads `collectors.mtg.json` (0.32 MB gzipped) at start and the 64 hash shards (1.8 MB, incompressible) in the background, all cached for offline use like the other index files. No new client dependencies. The first CI index build downloads ~110k images (about 1.5 hours); later ones only new or changed cards.
  - **Phone-test fixes (2026-11-10).** The owner's first iPhone test (live site, M2 code) passed unsleeved, upside-down, sleeved, foil, a brown table and a basic land in good light, and said "no card" to a photo of feet. It failed in dim light, on a token, on Star Trek planet cards (translucent title bar over busy art) and on the borderless foil Dominion Saboteur (`trk` 345); tilting the phone back made OCR fail; live mode sat on "Reading…" forever on cards it couldn't read; it felt a little slow. Fixed in PR #2:
    - **Steep tilt:** detection judged an outline's width:height against 63:88 as it appeared, so beyond ~40° a card was rejected (and at 30–35° outscored by its own art box). Outlines tilted 15–70° are now judged with the perspective taken out (`vision/perspective.ts`, Zhang & He); below 15° the outline is used as before, so flat cards detect exactly as they did. Detections carry `tilt`; the quality gate advises "Hold the phone flatter" above 35° (advice, not a refusal), and live mode shows it in place of "blurry", which a stretched far edge otherwise triggers.
    - **Title from the frame:** when the photo holds ≥ 1.25× the rectified card's detail along the title band (full-size photos, 1080p), the title is warped straight from the frame, as the collector line already was.
    - **Outline fallback:** when the chosen outline's name confidence is < 0.5, the other outline that was read is identified too and the more confident result kept (a card-shaped patch of background around the card, with an unreadable title, read as "Couldn't read" before even though the art matched).
    - **Artwork veto:** when every printing of the top name has artwork > 48 of 128 bits away (unrelated cards average ~64; true matches under glare stay ≤ 36), name and printing confidence are capped at 0.5. Found on `phone-1080`: OCR read a real name ("Penance") out of a tilted Forest's texture and auto-accepted it.
    - **Live mode:** `LiveSession` reports a phase (`empty`, `settling`, `reading`, `read`); a read that throws or finds nothing is retried on the next steady frames and given up after 3, with "Couldn't read this card", a hint from the quality gate's advice, Try again and Search by name. A card already read says "Take it away to scan the next one" with a Read again button, instead of "Reading…". Results below 0.5 name confidence say "Couldn't read this card" and show the guesses (the right name is among them about 1 time in 4).
    - **Dim light:** `too-dark` (mean luma < 35) did fire on genuinely dark frames (38 of 51 dark scenes), but phones brighten dim scenes into grainy, normal-looking frames that passed. The gate now measures noise (Immerkær) and advises more light when luma < 70, or noise > 1.8 with luma < 90 (61% of brightened-dim scenes, 11% of normal ones; shown only as a hint).
    - **Flashlight:** a Flashlight button in live mode wherever the track reports `torch` (Chrome on Android; Safari on iOS 17.4+). iOS 18's `getSettings()` reports the torch off while it is on (WebKit bug 280970), so the button shows the state asked for.
    - **Debug readout:** `?debug=1` (remembered; `?debug=0` clears it) shows per-frame `capture · pixels · detect · total · wall` ms, fps, tilt, light, noise and sharpness in live mode, and per-stage timings and confidences under each result.
    - **Eval, before → after** (0 wrong auto-accepts in every set at 0.9; the sweep shows 1 wrong at 0.8–0.85 on `phone`, so the threshold stays). `phone` (456 photos): name 72.6% → 85.1%, printing 59.6% → 71.3%, top-5 printing 71.5% → 83.8%, auto-accepted 30.0% → 36.2%. By scene, name: plain 94.1% → 93.4%, tilt 30–42° 78.7% → 80.0%, **tilt 42–55° 5.2% → 79.2%** (detected 42.9% → 88.3%), dim 82.2% → 82.2%. By kind, name: Star Trek 72.1% → 86.5%, planets 73.3% → 86.7%, tokens 67.8% → 84.4%, foil 55.6% → 74.1%. `phone-1080`: name 73.2% → 85.7%, printing 61.4% → 72.4%. Standard: name 91.9% → 92.2%, printing 74.1% → 74.4%, auto-accepted 38.8% → 39.1%, goal subset unchanged. Hires: name 95.3% → 96.7%, printing 74.7% → 75.3%. Latency p50/p95 (Node, M-series Mac): standard 209/427 → 213/474 ms, phone 194/432 → 194/426 ms.
    - **Still failing on the phone set:** dark-bordered tokens on dark mats (not detected, as in M2), very dark frames, and the borderless Saboteur on a busy patterned background (its art runs to the edge, so the card's outline merges with the background; it reads on a plain one). 1080p frames from the phone set are upscaled from 488-pixel scans, so they understate a real 1080p camera; `--set hires` (collector number read 44% → 61% at 2×) is the better guide. Which token the owner tried is unknown.
  - **Follow-up fixes (2026-11-11, PR #3).** PR #2 was merged and the index rebuilt with fingerprints. The owner's second iPhone test passed: several Star Trek cards and a planet, a basic land (right art), the borderless foil Dominion Saboteur, on a plain background too, a sleeved card, a promo (right code), tokens, and the flashlight. Four fixes followed:
    - **Borderless card among other cards:** The Holodeck (TRK 346, art to the edge), photographed with other cards touching it, gave "No card found" (`tests/fixtures/real-scans/holodeck-trk-346-on-table.jpg`, labelled in `labels.json`; the photo is gitignored). Photos (`centerFallback`, also on in the eval) now look for the card the photo is centred on when no outline is found, or the one found yields a name confidence < 0.5:
      - `vision/centerCard.ts` makes card-sized rectangles from the long edges either side of the middle, allowing for a slightly off-straight view.
      - `identify.nearestArt` ranks them by the closest fingerprint in the whole index, all sampled from one canvas of the frame in one pass (~115 ms for 48 in Node). The best one is refined once over the found edges.
      - The guess is kept only at name confidence ≥ 0.5, never auto-accepted, and noted in the result ("The card's edges weren't clear…").
      - "No card found" now explains what to change.
    - **Stacked cards in live mode:** the session counted a new card only after the frame emptied, which stacking never does.
      - `LiveSession` now keeps the read card's fingerprint and outline. A steady card whose fingerprint differs by > 24 of 128 bits is a new card.
      - An identical copy counts once "Scan next card" has armed the session (`arm()`) and the view was disturbed since (the card left view, or its outline moved > 10% of its diagonal). So two copies count as two, and a card left lying, or nudged, counts once.
      - A copy put down exactly in place while the result panel was open (no frames processed) is not noticed. A different card is.
    - **Updates:** the service worker moved from `autoUpdate` to `prompt`.
      - `ui/updates.ts` checks for a new version when the app comes back into view (`visibilitychange`, `pageshow`: iOS resumes home-screen apps without reloading) and hourly. `ui/UpdateBanner.tsx` offers Reload and never reloads on its own.
      - Batches are written to IndexedDB as they change, so reloading loses only an unsaved scan result on screen.
      - Installs from before this need one full close (swipe the app away) to pick it up.
    - **Timings inside the app:** a "Testing" section at the bottom of the Scan tab switches "Show timings" and "Sharper camera (1080p)", the same remembered settings as `?debug=1` and `?camera=1080` (iOS home-screen apps share neither Safari's storage nor its address bar).
    - **Eval, before → after** (0 wrong auto-accepts in every set; sweeps unchanged, so 0.9 stays):
      - **Holodeck photo:** "Quag Feast" at 0.18 → The Holodeck TRK 346 at 0.96 (review).
      - **`phone`:** name 85.1% → 87.7%, printing 71.3% → 72.6%, top-5 printing 83.8% → 86.2%, auto-accepted 36.2% → 36.2%. By scene, name: plain 93.4% → 96.1%, dim 82.2% → 86.8%, tilt 42–55° 79.2% → 79.2%; special treatments 68.9% → 76.7%, Star Trek 86.5% → 88.3%.
      - **`phone-1080`:** name 85.7% → 87.9%, printing 72.4% → 73.5%.
      - **Standard and hires:** unchanged (name 92.2% / 96.7%, printing 74.4% / 75.3%).
      - **Latency:** the fallback costs a few hundred ms on the cards it runs for. p50/p95: phone 194/426 → 215/556 ms, standard 213/474 → 206/491 ms.
    - **Dropped:** a tighter check on perspective-corrected shapes (within 12% of 63:88) lost a sixth of the steep-tilt detections, and the centre search is what fixed the Holodeck.

- **M4: built (2026-11-12, PR #5, not yet merged or phone-tested).** Continuous mass scanning: the camera keeps watching, confident cards go straight into the batch and the rest wait in a review queue.
  - **Intake** (`session/intake.ts`, used by live mode and photos): a read with exact-printing confidence ≥ 0.9, quality OK, and a printing in the batch's locked sets is added at once, with the finish the batch asks for (`GameAdapter.defaultFinish`: nonfoil, or foil/etched when "All foil" is on or the printing only comes that way). Everything else, unreadable cards included, goes to the review queue (`reviews` table, Dexie v2) with its crop (JPEG bytes), candidates, reason and the batch settings at scan time. Nothing is dropped.
  - **Live mode** (`capture/Scanner.tsx`): no result screen. A big counter (cards in the batch + waiting for review), the last 5 cards as thumbnails with one-tap Undo (`capture/recentScans.ts`, in memory), a green or amber flash over the camera, "Wrong? Read this card again", and a screen wake lock while the camera runs (`capture/useWakeLock.ts`).
  - **Counting copies** (`recognize/liveSession.ts`): a different card (fingerprint > 24 of 128 bits away) counts as soon as it is steady. An identical copy counts once the card was gone or moved > 10% of its diagonal for ≥ 2 frames in a row (`DISTURBED_FRAMES`) and then settles. A card that leaves for ≥ 3 frames is forgotten. A card left lying, nudged, or missed by detection for one frame counts once. The PR #3 "Scan next card" arm is gone, along with its gap (a copy put down while the result screen was open).
  - **Sound and haptics** (`ui/feedback.ts`): one high beep when added, two lower notes for review. Web Audio, unlocked by the Start camera tap or any tap on the scanner (a touch counts on pointerup, not pointerdown). iOS: no `navigator.vibrate`, and the switch-checkbox haptic trick needs a real tap since WebKit bug 285120 (Jan 2025), so an iPhone gets sound and the flash only; Android also vibrates. The silent switch mutes Web Audio unless "Sound: on, even in silent mode" sets `navigator.audioSession.type = 'playback'` (pauses music).
  - **Batch settings on the Scan tab** (`capture/ScanSettings.tsx`): Sets (lock), All foil, Language, Condition. New index file `sets.<game>.json` (every set's code, name, date, printing count; 88 KB, 14 KB gzipped) for choosing sets by name; an index without it falls back to typed codes.
  - **Set lock in recognition** (`identify.ts`, `lockSets` on `PrintingSources`): a name's printings outside the locked sets are dropped when it has one inside them; a name with none is ranked 0.3 lower and flagged `outsideLock` (never auto-accepted, reviewed with "This card isn't from the locked sets"). Within the locked sets, a collector number alone names the card when the set code didn't read. Off by default.
  - **Review tab** (`review/ReviewQueue.tsx`, `review/ReviewCard.tsx`): the crop beside the chosen candidate's image, candidates ranked below with why each was picked, other name guesses when the name is unsure, all printings of a name, search by name (`search/PrintingPicker.tsx`), foil and quantity. Keys: 1–5, Enter, X, F, +/−, S, ←/→. "Use <set number> for all N <name>" accepts every waiting review whose best guess is that name. A photo that needs review shows the same card on the Scan tab.
  - **Batch tab:** "Change printing" on every row (all printings of the name, or another card by name; keeps the finish when it can, merges with a matching row), "Merge another batch into this one", and full JSON backup and restore (`session/backup.ts`: every batch, its cards and its waiting reviews with crops as base64; a batch that still exists is restored as a copy named "… (restored)", nothing is overwritten). Download or Web Share.
  - **Eval** (`--lock true-set` locks each card's batch to its own set, `--lock other-set` to one it isn't from). Default numbers are unchanged card for card (standard: 0 of 320, phone: 0 of 456 cards differ from main). Standard, locked to the true set: name 92.2% → 93.4%, printing 74.4% → 91.6%, printing-or-twin 86.6% → 92.2%, top-5 printing 91.3% → 94.4%, auto-accepted 39.1% → 65.6%, 0 wrong (sweep: 0 wrong down to 0.8). Goal subset: printing 72.5% → 96.7%, auto-accepted 44.0% → 83.5%. Locked to another set: 0% auto-accepted (as designed), name 92.2% → 91.9%. Phone, locked to the true set: name 87.7% → 88.2%, printing 72.6% → 84.6%, printing-or-twin 78.5% → 85.1%, auto-accepted 36.2% → 51.5%, 0 wrong.
  - **Tests:** `tests/e2e/live.spec.ts` plays a generated video of fake cards through Chromium's fake camera (`--use-file-for-fake-video-capture`, `tests/e2e/liveVideo.ts`): a card left lying counts once, an identical copy after it was taken away counts, a different card put on top counts. Typecheck, 337 unit tests and 46 e2e tests pass on Linux in Docker (`mcr.microsoft.com/playwright:v1.65.0-noble`, Node 26), the steps of deploy.yml's verify job; that run caught a race a Mac run hid (the foil switch only showed the saved value). Packing the repo with macOS `tar` needs `COPYFILE_DISABLE=1 --no-xattrs`, or `._*.test.ts` files break vitest.
  - **Not done / unknown:** (1) throughput on a phone: not measured yet; the debug readout now shows the last read's stage timings and cards/min. (2) "Apply to all similar" matches on the best-guess name only. (3) Batch items keep no crop, so changing a printing from the Batch tab shows the candidates' images, not the user's scan. (4) The recent strip lives in memory: a reload empties it (the cards stay saved).
  - **Follow-up fixes (2026-11-12, PR #6, not yet merged or phone-tested).** PR #5 was merged and the index rebuilt with `sets.mtg.json`. The owner's first iPhone test of M4 used a red deck box as a chute, with the flashlight on, mostly Star Trek cards including foils. It passed beeps, flash and counter, stacked different cards, identical copies, a face-down card to review, Undo, the Review tab, Change printing, merge, and backup/restore. Four fixes followed:
    - **A card left lying was counted again and again** (a foil about 10 times in 30 s). Cause, measured: with a flashlight hotspot, the same card's live fingerprint moves from frame to frame past the 24-bit "different card" threshold (hotspot shifted 15 px: p90 26 bits; strong foil shimmer: p90 44; different cards ~52). Detection losing the card for ≥ 3 frames also forgot it. Now (`liveSession.ts`):
      - A different look must persist for 2 checks (`DIFFERENT_CHECKS`).
      - The re-read must then find a different card (`sameCard`): a different name; both reads sure of different printings; or art more than 44 bits away (`SAME_CARD_DISTANCE`). Otherwise nothing is counted, and that look is kept as another look of the card (up to 12).
      - When detection loses the card or its outline jumps, the spot where it lay is fingerprinted (`SignatureProbe`). If the card still looks the same there, it hasn't gone.
      - Identical copies still count after a real disturbance (the spot looks different for ≥ 2 frames).
      - Live mode reads after 2 steady frames (`LIVE_STABILITY`). The debug readout counts "same card read again, not counted".
      - `tests/e2e/live-glare.spec.ts` (a fake foil under a hotspot, with shimmer bands and blurred frames, then a different card on top) fails on PR #5's live code and passes now.
    - **Flashlight glare** (`vision/glare.ts`):
      - It finds a compact, roughly round, blown-out blob inside the card's border (not a light text box or a streak) and paints it and its halo over from the surroundings.
      - With a hotspot, the de-glared card is matched as extra queries (cards without one keep exactly their old queries). The live signature carries both looks, compared as their closest pair.
      - A medium hotspot's distance to the index drops from a median of 18 to 12; a very large one blows out too much art to recover.
      - The quality gate gives `hotspot` advice at ≥ 0.8% of the card. Live mode then says "Glare from the flashlight: turn it off, or light the cards from the side" while a card settles; it is not a refusal.
    - **Speed** (the first iPhone numbers were 30 cards/min; a read took 372 ms, of which hash-search 171 and collector 88; per frame, detect 79 ms; cards waited on "Hold still: blurry" at sharpness 41):
      - The global fingerprint search is one allocation-free loop with an exact early exit: same hits; Node 7.5 → 2.5 ms, no-JIT 277 → 136 ms. Under throttled Chromium that stage is mostly loading the hits' printings shards, so the search is now skipped for a sure title (≥ 0.9) whose art is within 24 bits (`SURE_TITLE_ART`, was 16).
      - The collector OCR is skipped when a sure title's art settles the printing (best ≤ 18 bits with ≥ 0.97 of the printing evidence: `ART_SETTLES`). A de-glared query's collector crop is no longer read twice.
      - The blur gate (`minSharpness`) went 60 → 30: down to 20, cards held back only for blur that would be auto-accepted were all right on every set.
      - Live frames are watched at 480 px (`LIVE_DETECT_SIZE`; 37% cheaper, finds cards at least as often). Reads still detect at 640: reading from the 480 outline improved the phone set (name 87.7% → 90.4%) but auto-accepted one wrong promo twin on the standard set.
      - Expected on the phone: per frame about 79 → 55 ms, and many reads without the search or the collector line. Not measured on a phone yet.
    - **Sound:** once, after the first card, where the silent switch matters (Safari's Audio Session API), a tip offers "Beep even in silent mode".
    - **Eval, before → after** (0 wrong auto-accepts in every set; each speed change alone changed 0 cards):
      - `phone-flash` (152, new): name 83.6% → 85.5%, printing 63.2% → 67.1%, printing-or-twin 67.8% → 73.0%, top-5 printing 80.9% → 83.6%, auto-accepted 21.1% → 27.6%. The global search ran on 148 → 94 cards.
      - `phone`: name and printing unchanged (87.7% / 72.6%), auto-accepted 36.2% → 36.4%. The collector line was skipped on 89 of 456 cards, and the global search ran on 247 → 212.
      - Standard: unchanged (92.2% / 74.4%), auto-accepted 39.1% → 39.7%, collector skipped on 52 of 320.
      - Sweeps unchanged (`phone` 1 wrong at 0.8–0.85), so 0.9 stays.
      - Node p50/p95: flash 222/709 → 218/707, phone 229/582 → 214/587, standard 219/516 → 204/519.
      - Throttled Chromium (4×), per frame: detect 36–43 → 26–30 ms.
    - **Tests:** 349 unit, 47 e2e, passing on Linux in Docker as deploy.yml's verify job runs them.
  - **Round 5 fixes (2026-11-12, PR #8, merged, not yet phone-tested).** The owner's fifth iPhone test (red deck box as a chute, flashlight on, 1080p, Star Trek cards, no set lock) added 15 cards and sent 30 to review. Clearly legible titles read as nothing ("Swamp"), "2" ("Orion") or "fulcan" ("Vulcan").
    - **Cause, from the review crops in the screenshots:**
      - The title line held non-letters: the title bar's outline above and below the name, the top of the art as a band (Orion), and the card's border at one end when the outline was a little off (Swamp).
      - The band's left edge clipped the first letter: "Jrion", "'ulcan".
      - "The title outside the frame" was the preview: a 3:4 box hid the top and bottom of the portrait 1080p frame, which the scanner saw whole.
    - **Rescue readings for a poorly read title** (`titleCrop.ts`, `pipeline.readTitle`). Only after the usual three renderings read < 0.85:
      - the cleaned line (`cleanLine`): rule rows near the strip's top and bottom, or thin ones anywhere, are erased, along with what is left of them and tall border blobs at the ends. Letters joined to a rule keep their rows, and blurred letters run together through the middle stay;
      - then the cleaned line from a wider band (MTG `title.wide`, x 10–478 of 488).
      - They count only when sure: ≥ 0.75, or ≥ 0.9 for a name under 5 letters.
      - Making the cleaned or wide line the first reading cost the standard set about 2 points of names. Blurred titles found by their art lost to short junk ("we" → Web, "- Tee" → Tek), which also fixed orientation wrongly.
    - **Live preview** (`capture/CameraPreview.tsx`): the camera's whole picture in its own shape, up to 58vh. The cut-off hint says "Move the phone back: the whole card must be in view."
    - **Dropped:**
      - brightest-channel grey under a colour cast (mixed on the owner's crops);
      - extending the collector band past the card's bottom edge for outlines that stop short of a dark bottom border. It was better on standard but worse on phone, where the band picks up background texture below the card. Vulcan's cut collector line stays unfixed.
    - **Eval, before → after** (0 wrong auto-accepts everywhere, no card lost its auto-accept; sweeps as before, so 0.9 stays):
      - `phone-redbox` (152, new): name 92.8% → 94.7%, printing 78.9% → 80.9%, auto-accepted 46.1% → 47.4%.
      - `phone-flash`: name 85.5% → 88.8%, printing 67.1% → 69.7%, auto-accepted 27.6% → 28.9%.
      - `phone`: name 87.7% → 87.9%, auto-accepted 36.4% → 37.7%.
      - Standard: name 92.2% → 92.8%, printing 74.4% → 75.0%, auto-accepted 39.7% → 40.3%.
      - Latency: p95 rose (standard 522 → 647 ms) from the rescue OCR on poorly read titles.
      - The synthetic red light is milder than the owner's box.
    - **Open:** Guidance Failure was counted three times in a row while dedupe caught 5 re-reads; whether these were 3 real copies is unknown.
  - **Test log (2026-11-13, PR #9, not yet merged or phone-tested).** iPhone QA went through screenshots, and the backup holds only waiting reviews. Now the scanner can record a test log and share it as one file.
    - **Where:** Scan → Debugging since round 6, "Sound and testing" before (`capture/TestLogPanel.tsx`).
      - "Record a test log": off by default, remembered, with the line "It stays on this phone until you share it". Nothing is sent anywhere.
      - "Include card pictures": on by default; each card as a 244×340 JPEG, about 10 KB.
      - A count of logged scans; Share (Web Share) / Download / Clear.
    - **Reads** (`session/testLog.ts`, `session/testLogRecord.ts`): one per live or photo scan.
      - Build (`__BUILD__`: package version + commit), user agent and settings (camera, flashlight, set lock, foil, language, condition, sound).
      - Frame size, per-stage timings and quality (light, noise, sharpness, tilt, glare, card width, in frame, issues, advice).
      - The raw title and collector OCR, the trace, the top 5 candidates with per-signal scores, and the confidences.
      - The outcome: added, review with its reason, or same card not counted with why (`LiveSession.lastSameCard`, `FrameOutcome.repeat`).
    - **Trace:** `Recognition.trace` records the paths recognition took. It is bookkeeping only: the standard eval gave the same result on all 320 cards.
      - `title:rendering-N` (1–3, or the rescue readings 4–5), `title:from-frame`, `title:upside-down`;
      - `outline:N`, `outline:fallback`, `center-guess`, `orientation-unknown`;
      - `deglared`, `hash-search`, `collector:skipped`/`digits`/`lookup`, `lock:number-lookup`, `lock:outside`, `gave-up`.
    - **Follow-up events**, linked by a scan id that travels with the card (`ReviewItem.scanId`, `BatchItem.scanIds`, kept through merges):
      - a review accepted as a printing (the ground truth), with how it was found (`via`: candidate rank, all printings, search, all similar);
      - a review discarded;
      - a thumbnail's Undo;
      - Change printing in the Batch tab (the ground truth for every read in the row).
    - **Storage and format:** a ring buffer of the last 300 reads in Dexie v3 table `testlog`. File format `manifest-testlog` version 1, documented in `tests/eval/TESTLOG.md`. `tests/eval/testlog-to-fixtures.ts` turns labelled reads into real-scan fixtures; a later Undo or discard removes a label.
    - **Tests:** 363 unit and 48 e2e, passing on Linux in Docker as deploy.yml's verify job runs them. The new e2e records a log, scans, undoes, resolves a review, downloads the file, checks it and clears it.
  - **Round 6: double counting (2026-11-14, PR #10, not yet merged or phone-tested).** PR #9 was merged. The owner's first test log (iPhone, red deck box, flashlight, hand-held phone) had one foil, Stray from History (TRK 130), counted 9 times in a minute, with 3 more reviews.
    - **Cause, measured on the log's own crops:**
      - Under a moving flashlight hotspot the same foil is 4–56 bits from its own look (median 36, p90 48). Different cards in the log are 34–62 apart.
      - So PR #6's "still there" check (≤ 24 bits) failed on 80% of frames. A card "disturbed" (outline moved > 10% for 2 frames) or "forgotten" (3 frames without an outline) was re-read as `copy` or `fresh`, and both counted whatever the read said.
      - Switching the flashlight (exposure, a jolted phone) set this off too. Overlapping reads were not the cause.
    - **Fix** (`recognize/liveSession.ts`; the worker's per-frame logic moved to `recognize/liveScanner.ts`, which runs in Node):
      - **Still there** while:
        - an outline is found within 25% of the card's diagonal from where it lies (`SAME_SPOT_SHARE`; the spot follows the card as the phone drifts); or
        - an outline farther off looks like it; or
        - the spot looks like it within 44 bits (`presenceSignature`: 25 placements shifted up to 12% each way, from one canvas).
      - **Gone** only after 3 frames in a row with none of that (`GONE_FRAMES`). A blown-out (> 35% at grey ≥ 250) or black spot is no news either way. Then the next card counts whatever it is, which is how identical copies count.
      - **Flashlight:** the app tells the worker (`cameraChanged`, at the tap and once applied). Nothing is gone for 1.5 s (`CAMERA_SETTLE_MS`), then the card is read once as a check (`camera` trigger), where the same name means the same card.
      - **Same card:** two reads with the same best printing are one card, however unsure (`CardIdentity.guess`). Review reads mark the card in view this way too.
      - **No overlap:** a frame that arrives during a read is dropped (`busy`). The Scanner never runs two loops' frames at once, and files a read even if its loop stopped meanwhile.
      - **Trade-off:** an identical copy counts once the card was taken away, or covered by the hand, for about 3 frames (0.4 s). An outline jump alone no longer counts as a copy.
    - **Debug log:** the UI now calls the test log the debug log.
      - "Sound and testing" became a visible **Sound** setting and a collapsed **Debugging** section (Show timings, Sharper camera, Record a debug log, Share/Download/Clear debug log).
      - Files are named `manifest-debuglog-YYYYMMDD-HHMM.json`; the format is unchanged (`manifest-testlog` version 1).
      - Live reads now record `live`: the trigger (`fresh`/`different`/`camera`/`again`), the distance, and the 24 frames before (outline, moved, spot distance, gone run, hold). Flashlight switches are recorded as `flashlight` events.
    - **Replay:** `npx tsx tests/eval/live-replay.ts <log>` (`--seed N`, `--no-camera-events`, `--verbose`) puts a log's card pictures back into made-up frames (phone drift and jumps, blur, flashlight blow-outs, an empty box between cards) and runs them through `LiveScanner` with real recognition. On the round-6 log, seeds 1–3, Stray from History was counted 8, 10 and 10 times on main; once now, with or without the flashlight notice. No other card was counted twice.
    - **Tests:**
      - New e2e `live-flashlight.spec.ts`: a foil under a wandering hotspot, the phone jumping, blow-outs with no flashlight notice, then a different card, then an identical copy after it was taken away. It fails on main and passes now.
      - The standard eval is unchanged on all 320 cards (recognition untouched).
      - 381 unit and 49 e2e pass on Linux in Docker.
    - **Cost:** the presence look takes about 13 ms in Node against 6.5 ms for a card fingerprint, and runs only on frames where no outline is near the card.
  - **Round 7 (2026-11-14, PR #11, not yet merged or phone-tested).** PR #10 was merged.
    - **The test:** the owner's round-7 debug log (iPhone, red deck box, 13 flashlight switches, Star Trek cards) had no double counts, 14 auto-adds and 23 reviews.
    - **The picks:** the owner then resolved the Review queue with the log on, which gave ground truth:
      - 12 accepted: 10 had the right printing first but were unsure, and 2 needed search;
      - 11 discarded as junk detections;
      - no Undo or Change printing on any auto-add.
    - **Collector line agreeing with the title** (`identify.ts`):
      - A clean collector line that names the title's card now vouches for it up to 48 bits of art (`ART_CONTRADICTS`; 26 with no title). That means number and set exact or close, or the number alone when only one printing of the name has it.
      - Constable Odo (title 0.90, TRK 230 number and set exact, art 46 under glare) had stayed at 0.8999 and gone to review.
      - Trace `collector:agrees`.
    - **Names one letter apart** ("A Good Day to Die" / "to Pie"): the art decides when all of these hold:
      - the title read is ≥ 0.9 similar, for a name of ≥ 6 letters;
      - the name's best art is ≤ 36 bits;
      - every look-alike name's printings are ≥ 44 bits and ≥ 14 farther.

      Trace `art-tie-break`.
    - **Collector parse** (`games/mtg/collector.ts`): TRK prints `C 0428`, and OCR made the rarity letter V, VU, J or a digit.
      - A zero-padded four-digit number now reads cleanly whatever stands before it ("V0230", "J0108", "0376").
      - A loose four- or five-digit number is also tried without its first digit ("2428" → 428), never for a year.
    - **Things that are no card** (live mode):
      - **Blank outlines:** an outline that is untextured and nearly one colour is never read or filed, and the session remembers it as no card, so a card dropped there later still counts. It is untextured when its `textureShare` is < 0.1 (blocks whose grey spreads by more than a fifth of their brightness, so dim text counts) and one colour when its `dominantColorShare` is > 0.65. Round 7's first "card" was the box's floor. No card in the eval sets or the logs is both.
      - **"No card" reads:** a read whose own detection (at 640) finds no card where live mode's (at 480) saw one counts as a failed try. When every try says so, nothing is filed, and a card counted before stays the card read last. The owner discarded all four such reads.
      - **Not fixed:** partial, inner (text or art box) and merged outlines. They are pieces of real cards, so their content looks like a card, and a sideways art box even has the card's aspect ratio. 6 of the 11 junk reads still went to review; this needs card-layout outline guesses.
    - **+1** (`capture/recentScans.ts`, `Scanner.tsx`): an identical copy put straight on top isn't counted by itself (round 6's trade-off).
      - The newest thumbnail of an added card has **+1**: one more in its batch row, undoable like any card, and logged as a `copy-added` event.
      - While a read card lies there, the hint says to take it away first or tap +1.
    - **Checked, not changed:** "Dominio oa" matched "Minion" over "Dominion Saboteur". Charging less for a cut-off long name would raise longer look-alikes against short exact reads ("Shock" against "Shocker"), and that read went to review anyway.
    - **Eval, before → after:**
      - 0 wrong auto-accepts in every set; names and printings unchanged.
      - Auto-accepted: standard 40.3% → 40.6%, phone 37.7% → 38.4%, phone-flash 28.9% → 31.6%, phone-redbox 47.4% → 48.0%, hires 43.3% → 43.3%.
      - Collector number read right: standard 35.9% → 36.6%, phone 19.1% → 20.2%.
      - The sweeps are unchanged, so 0.9 stays.
    - **Against the ground truth,** worked out from the logged scores and collector text (the log's crops are too small to replay the collector line):
      - 5 of the 10 right-but-unsure reads become auto-adds;
      - 5 of the 11 junk reads no longer file anything.
    - **Real-scan fixtures:** the 12 accepted reviews were added with `testlog-to-fixtures.ts`; the labels are committed and the pictures stay gitignored. On these half-size crops, `--only real` auto-accepts 1 → 2 with 0 wrong; names are 7/12 before and after, since the crops blur titles and lose the collector line.
    - **Tests:** 399 unit and 50 e2e pass on Linux in Docker.
  - **Round 8 (2026-11-15, PR #12, not yet merged or phone-tested).** PR #11 was merged.
    - **The test:** the owner's round-8 debug log (iPhone, build d37d501) had 28 live reads, 6 flashlight switches and one +1. Round 7's fixes held: no junk reviews, no double counts, and 14 auto-adds, all right.
    - **Collector number line** (`collectorCrop.ts`, MTG `collector` band):
      - TRK and SDS print `L 0309` over `TRK • EN ✒ <artist>`. In 12 of 28 reads only the lower line was read: the short number line has a fraction of the long line's ink and fell under the 35% strength floor.
      - Lines are now found by the ink in the band's left quarter (`LINE_FINDING_SHARE`), where both lines start. At 40% the artist's name still outweighed the number on some cards.
      - The band is y 620–680 (was 626–674): an outline a few pixels off had put a line outside it. It still stops at the card's bottom edge (round 5's band past the edge picked up background).
    - **A garbled collector line can't outvote a sure title** (`identify.ts`): when the title is ≥ 0.9 sure of one card, a collector match for another card counts for nothing unless that card's art is within 26 bits. A perfect "Dominion Saboteur" read had lost to Light of Promise MAR 46, read out of "…MARIT…" and a loose 46, with art 72 bits off.
    - **"Dominion …" isn't Minion** (`titleMatch.ts`, `NameIndex.hasWord`): 2 or more letters glued in front of a match cost like edits (1 each, not 0.3) when the whole reading word is a word of some card's name. Glued junk that makes no word stays cheap ("Riforest" is still Forest at 0.90; the unconditional version lost a Forest auto-accept on `phone`). "Dominion ae ao:" now has Dominion Saboteur first, "Dominion ee 40:" second by 0.01. Round 7's "Dominio oa" still gives Minion.
    - **Eval, main → after** (0 wrong auto-accepts in every set; the sweeps are unchanged, so 0.9 stays):
      - Auto-accepted: standard 40.6% → 44.4%, phone 38.4% → 41.4%, phone-flash 31.6% → 33.6%, phone-redbox 48.0% → 53.3%, hires 43.3% → 47.3%.
      - Collector number read right: standard 36.6% → 45.9%, phone 20.2% → 32.5%, phone-flash 28.3% → 32.9%, phone-redbox 32.9% → 42.8%, hires 50.7% → 60.7%.
      - Names: phone 87.9% → 88.2%, phone-flash 88.8% → 89.5%, others unchanged. Printings: phone 72.8% → 74.8%, phone-redbox 80.9% → 82.2%, hires 74.7% → 75.3%, others unchanged.
    - **Real-scan fixtures:** the round-8 log's 9 labelled reviews were added (21 in all; labels committed, pictures gitignored). `--only real`: auto-accepted 14.3% → 19.0% (A Good Day to Die, 0.66 → 0.94, TRK 428), number read right 9.5% → 23.8%, 0 wrong; names 61.9% and printings 47.6% before and after (Plains TRK 307 now right, Swamp TRK 309 now wrong from a half-size "0300"; both stay reviews).
    - **Not fixed:** partial outlines (Blastoneuron), as in round 7.
    - **Tests:** 404 unit and 50 e2e pass on Linux in Docker.
  - **Round 9 (2026-11-15, PR #13, merged as 64e7f51, phone-tested in round 10).** PR #12 was merged.
    - **The test:** the owner's round-9 debug log (iPhone, 720p, build 416f0b9) had 103 live reads in 7 minutes (flashlight on, then off, then locked to TRK). 74 cards were auto-added with none undone, about 80% of real cards (round 8: 61%), plus 20 reviews.
    - **A card merged into the card before it** (`liveScanner.identityOf`):
      - #20, a foil Plains put on Gray and Adira under the flashlight, was never counted or reviewed. The title didn't read and the collector line looked up Plains TRK 307, but the art fallback (≤ 44 bits) merged it.
      - Under the hotspot the two foils' crops were only 18 bits apart on the art half, 34 in all.
      - A read now names its card when its name is fairly sure, or when its best guess has a clean collector line (set and number) or artwork within 26 bits. Two reads naming different cards are two cards.
      - The 44-bit fallback stays for reads that name nothing: five such re-reads of the card in view in rounds 7–8 came at 34–42, the same as #20.
    - **Why a card went unread** (debug log):
      - Every trail frame now has `phase`, `steady`, `far` (the new-card check's distance to the closest look of the card read last), `light` and the quality gate's `issues`.
      - A `quiet` event records 2 s without a read, at most 5 in a row. TESTLOG.md documents both.
      - `live-replay.ts --verbose` prints them.
      - Measured on rounds 7–9's crops: no two consecutive different cards came within the new-card check's 24 bits (134 pairs, p5 38), and weighting the art half doesn't help.
    - **Steady through flipping outlines** (`vision/stability.ts`):
      - Detection flips between two or three outlines of one card a few percent apart: 15% of round-9 frames moved 6–10% of the diagonal while the card lay there. Each flip restarted the 2-frame steady count, so neither the card nor a new card on top was read. That is a likely part of "it wouldn't register".
      - A frame now counts as steady within 2% of any of the last 3 outlines. A sliding card still isn't steady.
    - **Set lock takes tokens** (MTG adapter `lockedSets`): a locked set takes its token set ("t" + its code; all 193 such pairs in the index are "… Tokens"). Borg TTRK 20 had gone to review as outside a TRK lock.
    - **A long name read only as far as its first words** (`titleMatch.ts`):
      - The words after a well-read start (≥ 7 letters, ≤ 0.3 edits per letter) cost 0.6 per letter, and the reading's garbled text where they would be is free.
      - Capped at 0.75 similarity, it is never a rival to a name read whole, and it is added beyond the top 5 (at most 2).
      - "Doninio ir Q O:," and "Dominio oa" now put Dominion Saboteur first.
      - The first try (5 letters, no guards) auto-accepted a wrong card on `phone`: an Island read as "stand" lost to Stand Firm.
    - **Checked, not changed:**
      - The "still there" probe stays at 44: it often says a new card is still there, but the new card was read once detection found it, and tightening it would bring back round 6's repeat counts.
      - Live detection at 480 px finds cards at least as often as at 640. Dark-bordered cards on dark, dim backgrounds remain the weak spot (55% on the synthetic dark-background tag): the M2 gap.
    - **Eval, main → after** (0 wrong auto-accepts in every set; sweeps identical, so 0.9 stays): names, auto-accepts and collector numbers unchanged in all six sets; printing phone 74.8% → 75.0%.
    - **Live replay** (rounds 6–9, seeds 1 and 2): missed cards 13 → 7, no new extra counts.
    - **Real-scan fixtures:** the 18 review-accepted reads, plus #20 labelled by hand (Plains TRK 307, foil): 40 labelled fixtures with pictures. `--only real`: name 57.5%, printing 47.5%, auto-accepted 15.0%, 0 wrong, before and after.
    - **Not fixed:** dark-bordered cards on a dark, dim floor; partial outlines; special frames (Grand Nagus Zek TRK 458, Captain Pike TRK 468).
    - **Tests:** 416 unit and 50 e2e pass on Linux in Docker.
  - **Title's first letter cut off (2026-11-15, PR #15, merged as 4b51b8c, phone-tested in round 10: `title:rendering-6` won 12 times).** Found in round 9's log by a side session.
    - **The symptom:** 14 of 94 non-repeat reads lost or misread the title's first letter ("Jnexplored Territory", "ionstable Odo", "Jommand Decision"). Five of the round's 13 unsure-name reviews came from this alone.
    - **The cause:** when the outline lands on the card's frame line (a dark border in the red deck box), the first letter starts at about x=15 of 488. MTG's `title.search` starts at x=26. The wide band (x=10) was only the last rescue: read below 0.85, cleaned, counting from 0.75. These readings mostly scored 0.85–0.89, so they never tried it.
    - **The fix** (`pipeline.readTitle`, `TitleCrop.widened`): below the auto-accept bar (0.9), the same line is read from the wide band, binarized like the first reading (trace `title:rendering-6`).
      - It counts when it reads the same name more surely, or another name at the rescue bar: 0.75, or 0.9 for a short name.
      - "Short" means what matched, a face or a printed alias, not the full name. This applies to the old rescues too: junk "Il" had read as Island through its French alias "Ile", and "ar" as Far // Away.
      - A short name needs the rescue bar even when it is the same name.
    - **Dropped:** reading it only when ink touches the band's left edge, which fires on 83% of standard-set cards (the title bar's own outline). Making the wide band the first reading stays out, as round 5 found.
    - **On the app's crops of the listed reads:** 6 of 14 now read in full (2 did on main), and 3 are added instead of reviewed.
    - **Eval, main → after** (0 wrong auto-accepts in every set; sweeps identical, so 0.9 stays):
      - Names: standard 92.8% → 93.1%, hires 96.0% → 96.7%, others unchanged.
      - Auto-accepted: phone-flash 33.6% → 34.2%, real (40) 15.0% → 17.5%.
      - Latency (Node, M-series Mac): about +10 ms at p50, +50–160 ms at p95.
    - **Tests:** 418 unit and 50 e2e pass on Linux in Docker.
  - **Round 10 (2026-11-15, PR #16, merged as f4502b2, phone-tested in round 11).** PRs #13–#15 were merged (main 879d71e).
    - **The test:** the owner's round-10 debug log (iPhone, 720p, TRK lock throughout, foil switch on for the last 29 reads) had 152 live reads in 14 minutes. 95 cards were auto-added and 2 undone, both double counts (#4, #36), so 0 wrong cards. That is about 75% of real cards. The owner: much better in the orange light, but a foil Constable Odo was hard, and copies put on top should count without +1.
    - **A much surer re-read stands in for the read it was counted as** (`liveScanner.muchSurer`, `Scanner.upgrade`):
      - #143, the foil Odo, was counted as a junk outside-lock review (Sage's Reverie, 0.05). Its re-read at 0.90 (#144), and four more, settled as the same card and were dropped.
      - A same-card re-read now replaces the counted read when it names a card that read didn't, clears the bar to be added, or is 0.3 more confident; never in place of a card that was added.
      - The Scanner removes the waiting review and files the new read, added if it clears the bar. Debug-log event `replaced` [old, new].
    - **Junk after a name read whole** (`titleMatch.ts`): 0.15 a letter (not 0.3) after a name read exactly as whole words, then a space, for names of ≥ 6 letters.
      - "Constable Odo Btots" (mana symbols) went 0.875 → 0.94.
      - A shorter name the best one goes on from ("Forest" for "Forest Bear") is no rival when the best one reads ≥ 0.95.
      - Short names keep 0.3: the first try let "Ow", "Ile" (Island's French name) and "stand" outscore the artwork.
    - **The set lock steers candidates** (`identify.ts`):
      - A name with no printing in the locked sets loses 1.0 (not 0.3) unless its title reads ≥ 0.85. Grim Physician THB at title 0.72 no longer beats Photosynthetic Physician TRK at art 26. Clearly read out-of-lock cards (Bristly Bill SDS 15, Ezri Dax TRC 221) still come first, flagged.
      - In-lock global fingerprint hits count out to 34 bits (26 otherwise).
      - TRC is not added to a TRK lock: the owner has TRC cards.
    - **A long name read only as its last words** (`titleMatch.ts`), the mirror of round 9's cut-short rule: ≥ 7 letters read well, missing words at 0.6 a letter, capped at 0.75, added beyond the top 5. "ie Physician 44", "getaformer", "ansporter Ops".
    - **Moved, not gone** (`liveSession.ts`):
      - #36, Rogue AI slid partly out of frame, was found 59% and 110% of its diagonal off at 48–50 bits, forgotten, and counted again.
      - When two of the three frames that took the card for gone still had an outline, it was moved. The same name or best printing read afresh within 4 s isn't counted.
      - Two frames with nothing in view end that, so a copy after a real removal counts.
    - **Detection gaps** (`vision/stability.ts`): up to 8 frames without an outline don't end a steady run (a foil under the flashlight was found 1 frame in 7–10 and lay 10 s unread). Why detection loses foils is still open: the synthetic flash set detects 97%.
    - **Debug log:**
      - a `gone` event with the frames that led to it (#4 was counted again 48 s on, with no trace why);
      - quiet spells go on after 5 as a summary every 30 s;
      - frames record `away` (the probe at an outline found far off);
      - a quiet spell with outlines on under half its frames carries a 180 px frame JPEG (while pictures are on).
    - **Copy on top** (Scan setting "Count a copy put straight on top (testing)", remembered, off by default): a cover shorter than 3 frames (a hand), then the card settling ≥ 5% of its diagonal off, reads it again (trigger `copy`) and counts. A nudge without a cover doesn't. Off until it is tuned on the owner's labelled test (4 copies stacked, nudges, a lift and put back).
    - **Eval, main → after** (0 wrong auto-accepts in every set at 0.9):
      - Auto-accepted: standard 44.4% → 44.7%, phone 41.4% → 42.1%, phone-flash 34.2% → 34.9%, phone-redbox 53.3% → 54.6%, real (68) 14.7% → 17.6%.
      - Names and printings unchanged or up; real names 55.9% → 57.4%.
      - Sweeps: standard 1 wrong at 0.80 and hires 1 at 0.85 (both printing twins; main had 0), so 0.9 stays.
      - Locked to the true set: real names 55.9% → 63.2%, printing 52.9% → 60.3%, auto-accepted 16.2% → 19.1%.
      - Locked to another set: 0% auto-accepted.
    - **Live replay, rounds 6–10, seeds 1 and 2:** the same extra counts as main (Swamp runs grouped by name, a Borg, Cetacean Ops after a flashlight switch). Missed cards 12 → 9. With copy-on-top on: the same (the replay has no hand covers).
    - **Real-scan fixtures:** the 28 review-accepted reads, 68 in all.
    - **Not fixed:** why detection loses foils, special frames (Grand Nagus Zek TRK 458), partial outlines.
    - **Tests:** 429 unit and 50 e2e pass on Linux in Docker.
  - **Review tab quick confirm (2026-11-15, PR #17, merged as d0c2899, phone-tested in round 11).** PR #16 was merged (main f4502b2). Most reviews aren't wrong, only a little under 0.9, and about 30 per stack took minutes one by one. UI only: recognition and auto-accept (0.9) are unchanged.
    - **The rules** (`review/quickConfirm.ts`): a review looks right at a name confidence of 0.8 or more with a printing that is clear or settled.
      - Clear: the printing's share of the confidence is ≥ 0.9, and the reason isn't unsure-printing.
      - Settled: the lock's number lookup, a clean collector match (set and number exact), the only printing of the name in the locked sets, or a printing the user set.
      - Otherwise it needs a look, even at a high name confidence. Two reviews at 0.90/0.95 were a foil full-art Plains TRK 307 guessed as Plains SLD 359, and printing twins are the same risk.
      - Clearly read outside-lock rows may look right, badged "not in <SET>".
      - Below 0.8, a clean collector line or art within 26 bits sorts first in "needs a look", the guess preselected.
      - Rows sort by name, set and number.
      - From the owner's labelled logs (rounds 7–10, 67 accepted reviews): at a name confidence of 0.8 or more the top guess was the exact printing 34 times in 34.
    - **What reviews keep:** the read's `trace` and the `lockSets` in force when scanned, a printing the user set (`chosen`), and whether the user marked the guess wrong (`markedWrong`). Reviews from before have no trace and use the batch's current lock.
    - **The tab** (`review/ReviewQueue.tsx`, `QuickConfirmRow.tsx`):
      - "Looks right" lists 88 px rows (scan beside guess, 60×84 pictures, set and number large where the printing was in doubt), with a ✓/✗ toggle on the right edge; tapping the rest opens the ReviewCard.
      - A sticky "Add N cards" bar sits above the home indicator. "Added N cards" offers a group Undo for 9 s, which then stays at the top of the tab until the next add or a reload (not stored). Rows marked wrong move to "needs a look", badged.
      - "Needs a look" is one by one as before. With nothing that looks right, the tab opens straight on the first card.
      - "Use <set number> for all N <name>" banners, after a card is added by hand, set that printing on the name's other reviews in place, which then look right; never on a row marked wrong.
    - **Store:** `acceptReviewGroup` returns what each review became; `undoAcceptedGroup` takes a group back out and queues the reviews again, once.
    - **Debug log:** `via: 'bulk'` and `cutoff` on these accepts, `bulk-rejected` for guesses marked wrong (labelled negatives for the cutoff), `bulk-undone` (the fixtures script drops those labels).
    - **Tests:** 437 unit and 51 e2e pass on Linux in Docker. The new e2e: under an M11 lock, a clearly read Sol Ring looks right while a junk read needs a look; add, then Undo.
  - **Round 11: the tests.** PR #17 was merged (main d0c2899). The owner sent two debug logs (iPhone, 720p, copy-on-top switch on). Two QA sessions also reviewed main d0c2899: one for UI and UX, one for code.
    - **Star Trek, TRK lock:** 143 reads; about 86% of cards auto-added. A hand reaching over a card lying there, lit by the flashlight, counted it again (2 undone).
    - **Doctor Who collector boosters, mostly foils, no lock:** 240 reads; about 49% auto-added.
      - 49 junk reviews to clean up.
      - Extended-art cards lying plainly in the red box went undetected.
      - Collector numbers read with 5 as 6 or 8.
    - The round was split into two PRs: UI and Review (#18), and recognition and live counting (#19).
  - **Round 11: UI and Review (2026-11-16, PR #18, merged as d8e1390, not yet phone-tested).** No recognition change.
    - **Review tab:**
      - "Needs a look" is a list too. Each row has an Add box, unticked; ticked rows join "Add N cards" with "Looks right", added and undone as one group (`via: 'bulk-ticked'`). "Tick all close matches" ticks the rows marked close match. The tab always opens on the lists.
      - Marks (wrong, ticked) are kept per batch while the app runs.
      - The right-edge control is an outlined "✗ Wrong" button: the green ✓ had marked a card wrong.
      - One by one, Add and Discard sit in a bar at the bottom, and each card opens at its top.
      - Quick-confirm fixes from the QA review:
        - the lock's number lookup settles only a printing whose number was read cleanly;
        - a loose or zeroed collector match isn't clean (by score: clean 1.6, loose 1.1);
        - banners skip rows marked on screen and reads that named nothing;
        - every review keeps the lock it was scanned under;
        - a double tap on Add adds once.
      - Group Undo leaves a card whose row was changed or merged where it went (it had counted twice).
    - **Scan tab:**
      - The last card's line, the hint, a full-size "+1 <name>" and a separate Undo sit above the camera, which takes the room left (`max(36vh, 100dvh - 24rem)`).
      - "Removed X · Undo" puts back a card taken out by mistake.
      - "Wrong? Read again" takes back the card read, not a +1 copy.
    - **Tabs and batch:**
      - Tabs read Scan · Review · Batch · Search, with the counts in badges. The app opens on the tab used last (Scan the first time).
      - The update banner sits in the page, never over the Add bar.
      - Batch rows are compact, with the rest behind Edit. Remove, or − on the last copy, can be undone. An Export button sits at the top.
      - Selects are 16 px, so iOS doesn't zoom.
    - **Printed names:** printings carry `printedName` (Scryfall's flavor_name or printed_name), shown with the card's own name beneath; exports keep the card's own name. It appears once the nightly index build adds it.
    - **Tests:** 440 unit and 51 e2e pass on Linux in Docker.
  - **Round 11: recognition and live counting (2026-11-16, PR #19, merged as f9001a6, not yet phone-tested).**
    - **A hand over a card** (`liveSession.ts` `left`, `liveScanner.ts` `emptySpot`):
      - Once the card read last is taken for gone, the same card read next counts only after the empty surface showed where it lay, 2 frames in a row. Until then it is that card back, not counted.
      - The empty surface is untextured (texture share < 0.1) and the colour of the picture's edges (chromaticity within 0.08). On round 11's pictures, empty spots were 0.00–0.03 against cards' 0.24 or more; a hand differs in colour.
      - An identical copy put straight on top, with no empty box between, needs +1 (or copy-on-top).
      - An outline with nothing on it (the box's floor) shows as no outline.
    - **Same card or not:**
      - After a card was taken for gone or moved, two reads sure of different printings are two cards, as are unsure reads of different printings that look different.
      - Copy-on-top needs a cover of 2 or more frames and a card settled 5% from each of its last 3 outlines.
      - A surer re-read replaces a read that named nothing only with the same best guess, unless no frame showed the card gone in between. The new read is filed before the old review goes.
    - **Junk reviews:** round 11's junk reads were the card's own text box. A good read whose outline encloses recent junk reads takes their place: middle inside, area ≤ 0.85, within 20 s, no card gone between (`pieceOf`, `Scanner.supersede`, logged as `replaced`).
    - **The worker stays:** the recognition worker lives as long as the app, so leaving the Scan tab keeps the card read last. A camera starting again checks the card in view.
    - **Detection** (`detect.ts` `rescue`):
      - The cause: the card's edges joined the lines where the deck box's walls meet its floor, so the best outline ran along the walls.
      - The fix: when nothing card-shaped is found, an outline with two good neighbouring sides is rebuilt from them by the card's shape.
      - On round 11's quiet-spell pictures, frames with no outline went 37 → 27 of 69, for about 1.5 ms more per frame.
    - **The art veto:** it no longer holds a title at 0.5 when the title reads ≥ 0.95 with the number read cleanly, or ≥ 0.97 with the set code, for one of the name's printings (in the lock, when locked). These were foils under the flashlight: title 0.98, art 50–56. Trace `art-veto-lifted`.
    - **Misread collector numbers** (`digitMisreads.ts`):
      - With a sure title and no printing of the name having the number read, the printing whose number is a likely misreading of it gets it as `close`. Swaps like 5/6/8 cost half.
      - When that is what made the printing sure, its confidence is capped at 0.85: 9 of 12 such picks on the owner's logs were right. Trace `collector:near`.
    - **Debug log:** frames record `empty`; quiet spells are capped at 200. `live-replay --hands` has a lit hand reach over cards.
    - **Real-scan fixtures:** round 11's 95 review-accepted reads, 163 in all.
    - **Eval, main → after:**
      - 0 wrong auto-accepts on all 12 runs, sweeps the same or better, so 0.9 stays.
      - Auto-accepts are never below main: phone-redbox 54.6% → 55.3%, phone locked to its set 57.2% → 57.5%, the rest equal. Phone-flash: names 89.5% → 90.1%, printings 69.7% → 70.4%.
      - The eval barely sees these changes; the replays do.
    - **Live replay, rounds 6–11:**
      - With hands: 224 extra counts on main, 22 after.
      - Without: the same extra counts as main in 13 of 14 runs (the other is the replay showing junk crops as cards), and fewer missed (15 → 11 and 15 → 10).
    - **Not fixed:** QA L-b (bridging gaps of up to 8 frames; fixing it would undo round 10's fix for foils), promo and List twins, special frames.
    - **Tests:** 452 unit and 52 e2e pass on Linux in Docker.
- **M5: built (2026-11-18, PRs #22–#24, merged, not yet phone-tested).** Bulk photo import, multi-card photos, and special frames. No change to auto-accept (0.9).
  - **Bulk import (PR #22).** "Import photos" on the Scan tab (the iPhone's picker with several selected, or Files; on a computer also "Import a folder" and drag-and-drop) reads photos one at a time through the same intake as a scan.
    - **The queue** lives outside the Scan tab. The worker opens each file itself (`importFile`: `createImageBitmap`, scaled to ≤ 3000 px, closed at once), so the page never holds the pictures. Pause, Resume, Cancel, progress with rate and time left, wake lock; photos picked mid-run join the same import.
    - **No image is dropped:** a file with no card is listed with its reason (not a picture, can't be opened, e.g. HEIC in desktop Chrome, no card found, read failed), with Retry and "Review it anyway".
    - **After a reload:** each file's outcome is in Dexie v4 (`imports`, `importFiles`), keyed by size + SHA-256 of the first 64 KB. Picking the same photos again skips the ones read. Import records follow their batch on delete and merge.
    - **OCR one line at a time** (`ocr.ts` `oneLineAtATime`), so an import and the camera reading together can't mix whitelists. The evals were identical card by card.
    - **Measured:** the 150 hires photos through the browser: 48.0% added with 0 wrong, 328 ms a photo. 1,000 small photos: longest main-thread task 52 ms, heap flat. A 48 MP photo peaks at +220 MB in desktop Chromium while it is scaled.
  - **Multi-card photos (PR #23).** A binder page or table spread is read card by card, from "Scan a photo" and from import.
    - **Finding cards** (`vision/multiCard.ts`, detection's opt-in `everything` option; single-card and live detection untouched): card-shaped outlines that hold a k×k grid (lines on seams, not busy art) or two or more card-sized outlines are pages or blocks and are split; pieces, repeats and outliers dropped; a found grid grows one card over in each direction.
    - **Reading** (`recognizeCards` in `pipeline.ts`): a photo counts as several cards only when two outlines surely name different cards (name ≥ 0.7, names > 3 letters); otherwise it is read exactly as before. Cut-off cards are read at ≥ 60% in view and never auto-accepted. Outlines that name nothing (empty pockets) are listed with "Review it anyway", never filed or dropped.
    - **The same page twice:** a photo sharing ≥ 3 cards and 60% of its cards with an earlier one in the import is flagged, with "Take them out" / "Keep them".
    - **New eval:** `tests/eval/multi.ts --set binder|spread` (24 synthetic binder pages, 20 spreads, from `large` scans at 3000 px, including the owner's Holodeck, Saboteur, Zek and Pike). Found: binder 11.3% → 91.9%, spread 10.5% → 88.8%; printing 9.1% → 74.2% / 9.2% → 67.1%; 0 wrong auto-adds. Single-card sets unchanged card by card under `run.ts --reader cards` (the app's photo path).
    - **Gaps:** dark-bordered cards on a dark table; two touching cards alone in a photo read as one; synthetic only; about 2.2 s a 9-card page in Node.
  - **Special frames (PR #24).** From rounds 6–11's 575 known live reads: borderless cards were added 38% of the time, extended-art 52%, normal 79%.
    - **Cause:** the outline was a piece of the card (text box, the part below the art, a slice of art) on 14–15% of special-frame reads; and the collector line's bullet read as a letter (`WHOCEN`), so the set code came out as "HOC".
    - **The card around a piece** (`recognizeFrame`, `CardRegions.pieces`): when a read's name confidence is < 0.75, the card each piece would belong to is tried, kept if its art is within 26 bits of the index (`nearestArtOfCards`), and read; a surer read replaces it, never auto-accepted. Given only the text box, 18 of 20 hires and 23 of 24 standard cards come back by name.
    - **`looseSets`:** the three characters before a letter where the bullet should be are a candidate set code too. Set conflicts on logged reads: special 45 → 17 of 132, normal 148 → 99.
    - **Eval tags by frame** (`tests/eval/frames.ts`: `frame:borderless`, `extended-art`, `showcase`, `full-art`, `normal`, `special`).
    - **Eval, before → after** (0 wrong everywhere): names standard 93.1% → 93.4%, phone 88.4% → 89.5%, phone-flash 90.1% → 90.8%, hires 96.7% → 97.3%; binder found 91.9% → 93.0%, spread 88.8% → 90.8%. Real (164) unchanged, since its crops are the pieces themselves.
  - **Index build retry (PR #25):** `scripts/download.ts` retries the Scryfall bulk listing and file (cut-off bodies, 5xx, 429 with Retry-After), after the 2026-11-17 nightly failed.
  - **Eval now (main a865516):** standard name 93.4% / printing 75.9% / added 44.7%, phone 89.5% / 76.1% / 42.3%, phone-flash 90.8% / 70.4% / 34.9%, phone-redbox 94.7% / 81.6% / 55.3%, hires 97.3% / 76.7% / 47.3%, real (164) 69.5% / 56.1% / 7.3%, lock true-set 94.7% / 93.1% / 71.6%, binder 89.8% / 74.7% / 41.4%, spread 88.2% / 68.4% / 47.4%. 0 wrong auto-adds in every set.
  - **Tests:** 512 unit and 59 e2e pass on Linux in Docker.
  - **Needs a phone test:** the photo picker with many photos (JPEG or HEIC handed over, opening in the worker, 12 MP and 48 MP memory, pause on lock, resume after a reload); a real binder page; Zek TRK 458 and Pike TRK 468 in the red box (should reach Review named); Doctor Who borderless and extended-art foils (more auto-adds with the set code read); the cost of the piece fallback on a live read.
- **M6: offline mode and index updates merged (2026-11-29, PRs #26–#29, merged as 372332a, d5e9e1c, 0619242 and 23e7727, not yet phone-tested).** The first part of M6 (plan in `m6-plan.md` in the shared project notes). No recognition change: every eval is identical card by card.
  - **OCR precache (PR #26):** on a first visit the recognition worker starts before the service worker controls the page, so Tesseract's files were never cached and the scanner couldn't start offline. The service worker now precaches the worker, both core JS files, the SIMD wasm and the model (Workbox `additionalManifestEntries`, no revision: the versioned folder is the version). `ui/ocrStorage.ts` cleans other versions' OCR files once. A new Tesseract version is precached before "Update ready" shows.
  - **Verified, atomic index builds (PR #27):** `games/indexBuilds.ts` checks every download against the manifest's sha256 (GitHub Pages ignores `?v=`, so an old URL could cache a new file), keeps one active build per thread, and switches to a newer one only once its files are cached; the old one goes at the next update. `games/indexUpdates.ts` checks 3 s after start, on return to view or online, and hourly (one tab, Web Locks). A file from another build is refused and starts a check. Measured 16 → 18 Nov: 60 files, 2.30 MB gzipped.
  - **Ready offline (PR #28):** after one visit the whole index (about 9 MB gzipped) and the OCR files are on the device; a build counts as complete only when every file is cached. Six background downloads at a time at low priority, scanner files first, storage checked and `persist()` asked. The footer says "Card data <date> · ready offline" (or downloading, %, updating). Offline search says a card's printings aren't on the device yet. Live scanning during the download: 23.1 ms worker time per frame against 23.2 after.
  - **256 printings shards (PR #29):** `shardCount` 64 → 256 (fingerprint shards follow). A busy nightly drops from 8.28 MB to 4.03 MB; the first full download is slower on a slow link (Slow 4G, 4× CPU: 57 → 77 s). Apps from before it read a 256-shard index unchanged; the first 256-shard nightly re-downloads the index once (about 9.8 MB).
  - **Tests:** each PR passed on Linux in Docker before merging (PR #28, the largest: 540 unit and 65 e2e). New e2e: the scanner works offline after one visit; a build switch with blocked or mixed files; every part of the app offline after one visit.
  - **Needs a phone test:** offline after one visit (also after re-adding the Home Screen app: does iOS send Tesseract's nested worker through the service worker?), airplane mode after the nightly, a dropped connection mid-download, the first download's time on mobile data.
  - **Follow-ups from their review** were fixed in the M6 wrap-up below.
- **M6 wrap-up: thresholds, speed test, accessibility (2026-12-03, PR #33, not yet merged or phone-tested).** With this, M6 is done apart from a speed run on a real mid-range phone.
  - **Thresholds, from the eval (index and bulk of 2026-12-02):** auto-accept stays at **0.9**. The sweeps show no room: at 0.85 the `phone` set auto-accepts one wrong card (standard and `phone-redbox` already one at 0.80). 0 wrong at 0.9 in every set:

    | Set | Name | Printing | Auto-added | Wrong at 0.85 / 0.80 |
    |---|---|---|---|---|
    | standard (320) | 93.4% | 75.9% | 44.7% | 0 / 1 |
    | phone (459) | 89.5% | 76.3% | 42.0% | 1 / 1 |
    | phone-flash (153) | 90.2% | 69.9% | 34.6% | 0 / 0 |
    | phone-redbox (153) | 94.8% | 81.7% | 55.6% | 0 / 1 |
    | hires (150) | 97.3% | 76.7% | 47.3% | 0 / 0 |
    | lock true-set (320) | 94.7% | 93.1% | 71.6% | 0 / 0 |

    The phone sets now hold 459 / 153 cards (newer bulk file). Quick confirm's 0.8 cutoff stays (34 of 34 right on rounds 7–10's labelled reviews). The owner's older debug logs were deleted, so the real-scan pictures for rounds 7–11 are gone; their labels stay. The 30 Nov log added 15 (179 labels): 60% names, 0 auto-added, 0 wrong. New logs will decide whether 0.9 can come down.
  - **Speed test** (`recognize/speedTest.ts`, Scan → gear → Debugging → "Run speed test", `capture/SpeedTestPanel.tsx`): the game's `speedCards` (`GameAdapter.speedCards`; 12 MTG printings across frames) are fetched from Scryfall, laid in 720×1280 frames, watched at 480 px five times each and read as live mode reads them. Shows watch ms, read ms, per-stage p50/p95, the cards a minute recognition allows (2 steady frames + the read frame + the read), and how many were right; "Copy result", and a `speed-test` event in the debug log. Live frames are dropped while it runs; nothing is added. `npm run speed` runs it in Chromium. In this container (4 cores, no GPU), p50 per frame / per read / cards a minute: 1× 58 / 431 ms / 99, 4× 69 / 538 ms / 80, 6× 94 / 792 ms / 56; 12 of 12 right every time. The p95 read (1.2–3.3 s) is the rescue OCR on poorly read titles. The goal of < 500 ms a card on a mid-range phone is not yet shown.
  - **Accessibility** (`tests/e2e/a11y.spec.ts`, axe-core WCAG 2.2 A/AA, Reduced Motion, after animations end): every tab, the scan result, Review as a list and one by one, the Scanner, Batch settings, Export and Batch options sheets, and the running camera pass. Fixes: grey text `zinc-500` → `zinc-400` everywhere and `zinc-300` on Review's candidate buttons (contrast); buttons are named by the words they show (WCAG 2.5.3): tabs "Batch, 3" (was "Batch (3)"; the badge is for the eye only), batch rows "<name> <set> …, edit", Review candidates "Pick <name> <set> …", quick-confirm rows "Open <name> …", foil buttons "Add foil CMM 410", and "Use CMM 410" (was "Use this printing").
  - **Index updates** (follow-ups from the PRs #26–#29 review): a manifest older than the build in use (a stale CDN edge, a rollback) is never switched to (`olderBuild`); a failed file waits 1 s, then 4 s, before its second and third tries (`RETRY_DELAYS_MS`); with no service worker coming (the dev server) the OCR check no longer retries every minute.
  - **Tests:** 559 unit and 72 e2e pass in this container (Node 26, Playwright 1.65). Recognition code is untouched; the standard set's numbers equal main's exactly.
- **Design pass (2026-12-01, not yet phone-tested).** UI only; recognition, counting and storage unchanged. Mockups and screenshots were approved by the owner first.
  - Tabs at the bottom with icons (`App.tsx`, `ui/icons.tsx`); fixed bars and toasts sit above them via the CSS variable `--nav`.
  - Scan is camera first: counter and "to review" on the camera, the hint over the picture while it runs. Batch scan settings open from one button in a bottom sheet (`ui/Sheet.tsx`, a modal `<dialog>`); sound, copy-on-top and Debugging sit behind the gear; Scan a photo, Import photos and Import a folder in a small menu (the file inputs stay in the page). One recent-cards strip: tap to choose, one +1 and one Undo.
  - Brand: violet accent (`--color-accent` #a99bff in `index.css`; green still means added, amber review), Space Grotesk for headings and numbers (`@fontsource/space-grotesk`, latin 700 only, precached), a burst at 25, 50 and every 100 cards (`capture/milestones.ts`).
  - Review has a count, a progress bar and "All clear!". Batch opens on totals, the name switches batches, ⋯ holds new batch, settings, merge and backup, and Export is a sheet of format tiles. "Markdown for AI" is now called "Markdown".
- **Tap feedback (2026-12-02, not yet phone-tested).** UI only. Drafts were shown as live demos and a walkthrough video, and the owner picked them first.
  - Tabs: a tapped icon dips and springs back and acts out its tab (`TabIcon` in `ui/icons.tsx`: Scan's frame closes on a card, Review's tick draws, Batch's cards fan, Search's lens looks around). A count that goes up bounces with a "+1" (`ui/TabBadge.tsx`; never on load, a batch switch or a drop).
  - Sheets spring up with their rows in turn and slide away (`ui/Sheet.tsx` closes after 200 ms); the gear turns while Scanner settings is open; the photo menu grows from its button.
  - Switches (`ui/Switch.tsx`): a real checkbox with iOS's `switch` attribute, invisible over a drawn track, so labels, tests and the haptic tick still work. Used for All foil, copy-on-top and Sound.
  - Sound over the camera is a switch with a speaker icon, crossed out when off (it was a "Sound on"/"Sound off" button that read like an instruction).
  - Copy, Download, Share, Merge and the backup buttons turn green with a tick and say what happened (`ui/DoneButton.tsx`); the status text stays.
  - The set lock is a checklist that stays put: search results stay in place, ticked ones fill violet, and "N sets locked" bounces.
  - All in `index.css`; with Reduce Motion, only colour changes and fades.
- **M7: Pokémon. Plan approved 2026-12-12** (TCGdex; Japanese and Korean too; Pokémon before Yu-Gi-Oh!). About five PRs: groundwork, index builder, adapter and eval set, exports, tuning from a phone test.
  - **Groundwork (PR #34, merged as 268dd62).** No visible change for Magic, and no recognition change: the standard eval gave the same result as main on all 320 cards (on a text-only index: this container can't fetch the nightly artifact with fingerprints).
    - The adapter fields above (`dataSource`, `foilLabel`, `thumbnailUrl`, OCR characters per region), and the export notes per game.
    - Batches: only batches of the same game merge; backups take every game this version knows (`isGameId`).
    - Offline: only the games in use are downloaded and kept (see Index artifacts).
    - One recognition worker for every game (`recognize.worker.ts`): each game's index is loaded once and kept, the OCR engine is shared, live mode reads the Scan tab's game (`load`), and imports and the speed test name their own (`prepare`, `importFile({ game })`, `speedTest(game)`). Switching live mode's game starts its session afresh. Before, a game change terminated the worker, and with it a running import.
    - Not yet: a game picker for new batches. It needs a second game to show and test, so it comes with the Pokémon adapter, after the owner has seen pictures of it.
  - **Card data, adapter and game picker (PR #35, merged as bee6309).** Pokémon cards can be searched, added, edited and exported; scanning them is the next PR.
    - **Index:** `scripts/games/pokemon.ts` (see Data sources), 64 printings shards. `build-index.ts` builds every game (`--games`, `--source game=path`); one game failing fails the build, so the deploy keeps the last full index. Each builder names its `collectorsSince` (Magic 2014-07-01; Pokémon all for now) and its `images` (`IndexImageSource`: picture URL, version, polite fetcher). The Actions cache key is `fingerprints-v1-` (it still restores the old `fingerprints-mtg-v1-`).
    - **Adapter** (`games/pokemon/`): finishes Normal, Holo, Reverse holo (`isFoil` is reverse only; `foilLabel` "Reverse holo"); languages English, Japanese, Korean; exports plain list, Pokémon TCG Live deck text (`4 Arven SVI 166` in Pokémon, Trainer and Energy sections, then `Total Cards:`), Markdown (extra columns type and rarity) and a plain CSV. Collector line: `G SVI EN 086/198`, `D 136/189`, `SV1S 020/078`, `TG01/TG30`, `SWSH284`, numbers keyed by their digits as the shared collector index keys them (so `TG01` and `001` share a key for now). Regions are first estimates, to be measured on TCGdex pictures with the eval set.
    - **New batch** (Batch → ⋯ → New batch): a sheet with the game, as one row per game (mark, name, data source, languages), and the name. The batch's line under its name starts with the game. A printing's buttons: one plain "Add", every other finish named ("Add holo", "Add reverse holo").
    - **The real build (2026-12-13):** about 65 s without fingerprints. English 21,439 printings in 193 sets (19,810 with a picture), Japanese 13,361 in 124 (4,010 with a picture), Korean 239 in 3 (none with a picture: TCGdex lists 95 Korean sets but cards for only SV4K, SV4M and SV5K). 35,039 printings, 8,550 names; the text index is 1.46 MB gzipped (names 0.16 MB, collectors 0.35 MB, 64 shards of at most 0.24 MB). Fingerprints: about 23,800 pictures, about 40 minutes at 10 a second on the first nightly, then only new cards. A two-set sample (sv01, SV9a: 349 pictures) decoded and fingerprinted; different cards average 31 of 64 bits apart on the art and 29 on the whole card, as for Magic, and the closest pairs are the same artwork in English and Japanese.
    - **Not yet** (then): Pokémon recognition and its eval set, first-edition and stamped variants, CJK title OCR (recognize Japanese and Korean cards by artwork and collector line instead; ask before adding a CJK OCR model, over 1 MB each).
  - **Scanning Pokémon cards (2026-12-13, PR #36, merged as a759fed, not yet phone-tested).** The scanner reads Pokémon cards with the same pipeline as Magic, tuned on a Pokémon eval set.
    - **Eval set** (`npm run eval -- --game pokemon`, `tests/eval/pokemonCards.ts`): 240 printings from the latest TCGdex snapshot, sampled by kind: 80 modern Scarlet & Violet and Mega Evolution Pokémon, 20 modern Trainers, 25 full art, 10 Energy, 30 Sword & Shield, 20 Sun & Moon, XY and Black & White, 15 from before 2011, 40 Japanese. TCGdex's `high.jpg` pictures (600×825, a little wider than 63:88) are warped to the card's shape and composited as for Magic. `--set phone` renders 300 (100 cards: 40 modern, 15 full art with foil sheen, 10 Trainers, 15 Sword & Shield, 20 Japanese; each plain, tilted and dim). `--lang <code>\|own` sets the batch's language (default `en`; `own`: each card in a batch of its own language).
    - **Detection** (`vision/detect.ts` `expandLightBorder`, `CardRegions.lightBorder`): the yellow or silver border is 19 px of 488 on every side. On a busy background the card's edge merges with the background while the border's inner edge stays a clean outline, so detection often stopped there. Each side that shows a step just outside, 0.85–1.25 border widths out with only border in between, is pushed out to it (at least two sides; with three, the fourth follows). A sleeve's edge (about 0.7 border widths out) stays outside the window. Pokémon skips Magic's dark-border expansion. On the eval set, outlines within 10 px of 488 of the card: 158 → 173 of 240.
    - **Collector line** (`collectorCrop.ts` `invertSolidBoxes`, `games/pokemon/collector.ts`): the set code printed white on a black box is turned inside out, but only blobs as tall as the line count as boxes (bold italic digits run together were being erased: "078" in "MEG EN 078/132"). The parser takes a number glued to junk before it ("608974/197"), tries a three-digit number past twice the set's size without its first digit (italic 0 read as 9 or 6), and reads a set size over 300 that starts with 7 as a 1 ("045/759"). A size that matches the printing's set size counts as a look-alike set code. With true outlines, numbers read on modern cards: about 4 → 13 of 41.
    - **Names with a logo** (`GameAdapter.logoNames`, `identify.ts` `sameReadingAs`): OCR can't read "ex", "V", "VMAX" and the like, so "Dudunsparce ex" reads as "Dudunsparce". The name dictionary maps each base name to its family (`faces`; 749 for Pokémon), a sure title loads them all, and the art picks one when its art is within 36 of 128 bits and every other is at least 16 bits farther (trace `logo-by-art`). Otherwise the title vouches for the family at 0.6 at most: read, but never accepted unseen.
    - **Language** (`GameAdapter.languagePrintings`, `PrintingSources.language`): every Japanese eval card shares its art with an English printing (within 16 of 64 art bits, most within 6), and English OCR can't read a Japanese title. So the batch's Language setting picks the printing: a name with no printing in that language ranks 1.0 lower and isn't a rival for the art. A clearly read English card in a Japanese batch stays English. The Scan tab, photos and imports pass the batch's language to the worker (`setLanguage`). Japanese cards whose TCGdex printing has no picture (9,351 of 13,361) are found as their English twin; Korean printings have no pictures at all.
    - **Eval, main → after** (index with fingerprints built from TCGdex 2026-12-13; 0.9 auto-accept unchanged):

      | Set | Name | Printing | Auto-added | Wrong auto-adds |
      |---|---|---|---|---|
      | Standard, English cards (200) | 72.5% → 76.0% | 65.5% → 70.5% | 38.0% → 46.5% | 1 → 0 |
      | Standard, Japanese cards in a Japanese batch (40) | 52.5% → 77.5% | 50.0% → 72.5% | 0% → 5.0% | 0 → 0 |
      | Standard, all (240), own language | 69.2% → 76.2% | 62.9% → 70.8% | 31.7% → 39.6% | 1 → 0 |
      | Goal subset (modern, clean, 60) | 86.7% → 91.7% | 81.7% → 86.7% | 60.0% → 73.3% | 1 → 0 |
      | Phone, English cards (240) | 67.5% → 70.4% | 60.8% → 64.6% | 30.4% → 41.2% | 2 → 0 |
      | Phone, Japanese cards in a Japanese batch (60) | 38.3% → 60.0% | 36.7% → 58.3% | 0% → 0% | 0 → 0 |
      | Phone, all (300), own language | 61.7% → 68.3% | 56.0% → 63.3% | 24.3% → 33.0% | 2 → 0 |

      Sweeps: standard 0 wrong auto-adds down to 0.75, phone 0 down to 0.85 (2 at 0.8), so 0.9 stays. In an English batch the Japanese cards come out as their English twins (10% and 13% keep the Japanese printing). Main had no language, so its Japanese cards were a coin toss between twins. Magic's standard set gives the same result as main on all 320 cards (on a text-only Magic index: this container can't fetch the nightly fingerprints).
    - **Not yet:** first-edition and stamped variants, Energy cards (3 of 10 names read), CJK title OCR (ask first: over 1 MB), Korean pictures, a Pokémon phone test.
- **M8: Yu-Gi-Oh! (2026-12-27, PR #38, not yet merged or phone-tested).** Yu-Gi-Oh! cards can be scanned, searched, reviewed, edited and exported. The owner asked for it "just to get it done", so it is one PR, and phone tuning is left for whenever someone has cards to test with.
  - **Index:** 14,178 cards with a TCG set, 38,830 printings, 14,334 artworks, 1,039 sets. Without pictures it is 13.6 MB raw in 64 shards; the pictures add about 180 MB to the site, one small file per card. (The plan said sheets of many pictures: a page shows a handful of cards from all over the index and would load a whole sheet for each.) See Data sources.
  - **Adapter** (`games/yugioh/`): cards are 59×86 mm (488×711). `rarityFinishes`: a finish is a rarity, always shown, chosen from a list in Review and the batch; the "everything is foil" setting is called "Highest rarity" (a new card gets the lowest rarity its code comes in, or the highest with the setting on), because neither the art nor the text says which. Exports: plain list, `.ydk` deck file, Markdown, YGOPRODeck collection CSV.
  - **Set code** ("LOB-EN001"), printed small on a shaded, mottled strip between the picture and the text box, or at the text box's bottom left on Pendulum Monsters:
    - `CollectorRegion.capitalHeight` says the line is found by its letters (`recognize/letterLine.ts`): strokes thinner than what surrounds them, dark or light, in letter-sized blobs side by side. The code is read from grey first, then black and white. `alternatives` are other places it may stand. On the 200 clean scans, numbers read went from about 1 in 7 to 89%.
    - `CollectorReading.wholeCode`: the reading is compared whole with each printing's code (`codeCost`: characters misread, missing or extra), so a code with a character or two wrong still picks the printing. A French, German, Italian, Spanish or Portuguese code finds the English printing.
  - **Detection:** the border is 13 px of 488; `lightBorder` pushes outlines out to the card's edge (within 15 px: 61 → 94 of 200). `pieces`: picture and title, picture, text box.
  - **Eval** (`--game yugioh`, 200 scans of real cards from Yugipedia laid into generated photos, index of 2026-12-27). "First run" is the adapter with the shared pipeline as it was, before the detection changes and the whole-code match, but with the letter finder:

    | Set | Name | Printing | Auto-added | Wrong auto-adds |
    |---|---|---|---|---|
    | Standard (200), first run | 79.5% | 54.5% | 38.0% | 0 |
    | Standard (200) | 81.5% | 63.0% | 44.5% | 0 |
    | Goal subset (modern, clean, 88) | 89.8% | 79.5% | 61.4% | 0 |
    | Standard, locked to the card's set | 83.5% | 79.5% | 59.5% | 0 |
    | Phone (306: plain, tilted, dim) | 78.4% | 58.5% | 28.1% | 0 |

    Sweeps: 0 wrong down to 0.7 (standard) and 0.6 (phone); 0.9 stays, as for the other games. By kind, names: Trap 88%, Effect 88%, Spell 87%, Normal 85%, Pendulum 80%, Synchro 75%, Link 73%, Fusion 67%, Xyz 67%. Foil 80%, blurred 71%, dim 71% (phone). Magic's standard set gives the same result as main on all 320 cards, and Pokémon's on all 240 (text-only indexes). p50/p95 in Node 510/1,618 ms.
  - **Known gaps:**
    - No real photo or phone test yet. The eval's cards are real scans, but its photos are generated.
    - The rarity can't be read from a card: set "Highest rarity" for the batch, or choose it in Review.
    - Which artwork a printing has isn't in YGOPRODeck's data: every printing of a card shows its first picture.
    - 1st Edition, Unlimited and Limited aren't recorded; the CSV's `card_edition` stays empty.
    - About 125 codes are printed by two sets (the 25th Anniversary reprints): they always go to review.
    - Japanese and Korean cards (OCG) aren't in the index. Cards in the European languages are found by artwork and set code only, never by their translated name, and exports write the English code.
    - The set code is read in about a third of generated photos (all or all but a character); without it, a card with several printings goes to review.
    - Foil names on dark Xyz cards, Skill Cards and tokens are the least tested.
    - Card pictures need a connection. The speed test has no Yu-Gi-Oh! cards (`speedCards`), since the site's pictures have no set code to read.
    - Nobody has imported the `.ydk` file or the CSV into a site or simulator yet; condition codes other than M and NM are unconfirmed (`tests/fixtures/formats/README.md`).
  - **Ideas, in the order they would help:** a phone test with a debug log; reading the passcode (8 digits at the bottom left, one per card) as a second name check; translated names as aliases (`cardinfo.php?language=fr`, `de`, `it`, `pt`); 1st Edition from the text beside the set code; telling rarities apart by the name's foil.

## Working agreements for Claude Code

- Work milestone by milestone. At the start of each milestone, post a short plan; at the end, summarize what works, what doesn't, and the eval numbers.
- Keep the main thread free: CV/OCR/ML only in workers. Profile on a throttled mobile CPU in DevTools.
- Ask before adding any client dependency larger than ~1 MB gzipped, or any paid or keyed service.
- No secrets in the client bundle. No card images in git.
- Prefer small, pure, tested functions in `recognize/` and `export/`.
- When unsure about an external format (CSV headers, import syntax), find or ask for a real sample instead of guessing, and put it in `tests/fixtures/formats/`.
- Update this file when an architectural decision changes.
