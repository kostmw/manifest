# Running it

Local setup, the nightly build, deploys, and what to do when something has stopped.

## Coming back after a long break

The site stays up on GitHub Pages by itself, and the app keeps working with its last card data. What stops is the nightly build, and its saved work runs out along the way:

| What | When it goes | What it means |
|---|---|---|
| The nightly build | About 60 days after the last commit, GitHub [pauses scheduled workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows) | New cards stop appearing |
| The saved fingerprints (Actions cache) | [7 days](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching) after the last build | The next build downloads every card picture again |
| The saved Yu-Gi-Oh! pictures (Actions cache) | The same 7 days | Until the next build, a deploy shows Yu-Gi-Oh! cards without pictures |
| The last card data (the `index` artifact) | 30 days after the last build | A deploy can't reuse it |

**Restart the build before you merge anything.** A merge starts a deploy. With the saved data gone, the deploy builds card data without fingerprints, and the live scanner then reads cards by text only until the next full build.

1. On GitHub, open **Actions → Build index**. If it says the workflow is disabled, press **Enable workflow**.
2. Press **Run workflow** on `main`. Allow about three hours: 111,000 Magic pictures at 20 a second, then 24,000 Pokémon and 14,000 Yu-Gi-Oh! pictures at 10 a second. The job stops itself at 5 hours.
3. It starts **Deploy** when it finishes. The deploy runs every test first.
4. Open the app. The footer should say `Card data <today> · ready offline` after a few minutes.
5. Now merge or push as usual.

If the build fails, its log usually names the cause:

- **Scryfall, TCGdex or YGOPRODeck changed something.** The builders are `mtg.ts`, `pokemon.ts` and `yugioh.ts` in `scripts/games/`. Each has unit tests with a small sample of the real data. If one game fails, the whole build fails, and the site keeps its last card data.
- **An old GitHub Action or Node version is no longer supported.** Raise the versions in `.github/workflows/` and `.nvmrc`.
- **A dependency can't be installed.** `package-lock.json` pins everything, so this is rare. Update one package at a time and run the checks below.

If only the tests fail in the deploy, the site simply stays as it was.

## What runs by itself

| Workflow | When | What it does |
|---|---|---|
| `build-index.yml` | Once a day, or by hand. It is set for 11:17 UTC, and GitHub often starts it hours later | Downloads card data and the pictures of new cards, builds the index, keeps it as an artifact, and starts a deploy. A few minutes on a normal night |
| `deploy.yml` | After a merge to `main`, after each nightly build, or by hand | Type check, unit tests, browser tests, then builds the site with the latest index and publishes it |

Nothing runs on a pull request, so run the checks yourself before merging. There are no secrets, keys or paid services anywhere.

## Working on it locally

Use the Node version in `.nvmrc` (26). Node 22 breaks the text reader in the tests.

```bash
npm ci
npm run dev          # the app, at http://localhost:5173
npm run check        # type check, unit tests, production build
npm run e2e          # browser tests, with their own small index and a fake camera
```

The browser tests need Chromium once: `npx playwright install chromium`.

### Card data

The app needs an index in `data/`, which is never committed. There are two ways to get one.

- **The real one, with fingerprints:** download the newest `index` artifact. With the GitHub command line tool:

  ```bash
  gh run download "$(gh run list --workflow build-index.yml --status success --limit 1 --json databaseId --jq '.[0].databaseId')" --name index --dir data
  ```

- **Your own:** `npm run index:build -- --fingerprints none` takes a few minutes. It reads cards by text only, and Yu-Gi-Oh! cards have no pictures. Without that option it downloads every picture, which takes hours the first time.

Useful options: `--games mtg` builds one game, and `--fingerprints cache-only` uses what is already in `.cache/fingerprints`.

### Accuracy tests

Run these before and after any change to recognition. They need an index with fingerprints, and download a few hundred card pictures the first time.

```bash
npm run eval                                     # Magic, 320 photos
npm run eval -- --set phone                      # held like a phone: tilted, dim
npm run eval -- --lock true-set                  # each card in a batch locked to its set
npm run eval -- --game pokemon --lang own        # Pokémon, each card in its own language
npm run eval -- --game yugioh                    # Yu-Gi-Oh!, 200 photos made from scans of real cards
npx tsx tests/eval/multi.ts --set binder         # binder pages
npx tsx tests/eval/live-replay.ts <debug log>    # live counting, replayed from a real session
```

The report is `.cache/eval/report/index.html`, with a picture of every failure. All the options are in [CLAUDE.md](../CLAUDE.md) under "Commands".

### From a phone test to test data

1. In the app: Scan → gear → Debugging → **Record a debug log**, then scan and resolve the reviews.
2. **Share debug log**, and save the file somewhere that lasts. The pictures in it are the only copy.
3. `npx tsx tests/eval/testlog-to-fixtures.ts <file>` turns every card you confirmed into a labelled test picture.

[TESTLOG.md](../tests/eval/TESTLOG.md) describes the format.

## Working with Claude in the cloud

The project was built with Claude Code, and [CLAUDE.md](../CLAUDE.md) is its briefing. A cloud session needs these sites on its network allow-list:

- `api.scryfall.com`, `data.scryfall.io`, `cards.scryfall.io` for Magic's data and pictures;
- `api.tcgdex.net`, `assets.tcgdex.net` for Pokémon's;
- `db.ygoprodeck.com`, `images.ygoprodeck.com` for Yu-Gi-Oh!'s, and `yugipedia.com`, `img.yugipedia.com` for its accuracy test;
- `kostmw.github.io` to look at the live site.

Downloading the nightly index also needs GitHub's artifact storage (`productionresultssa*.blob.core.windows.net`, where the number varies). Without it, build an index there with `--fingerprints none`.
