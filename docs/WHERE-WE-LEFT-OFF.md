# Where we left off

_Last updated 2026-12-27. Update this page whenever a piece of work ends._

Manifest does what it set out to do for Magic, and does it for Pokémon on generated test photos. The site is live, and its card data rebuilds itself every night. What's left is mostly trying it with real cards.

## State of each part

| Part | State |
|---|---|
| Search, batches, exports, backup | Done |
| Live scanning of Magic cards | Done. Eleven rounds of phone tests with real cards shaped it |
| Review queue | Done |
| Bulk photo import, binder pages, table spreads | Built and passing on generated photos. Barely tried on a phone |
| Works offline after one visit | Built and tested in Chromium. Not checked on a phone |
| Design and tap animations | Done and live. No feedback from a phone yet |
| Pokémon search, lists and scanning | Live since 2026-12-23. Never tried with a real card |
| Yu-Gi-Oh! | Being built |

The milestones are named M0 to M8 in [CLAUDE.md](../CLAUDE.md): M0 to M7 are merged, and M8 is Yu-Gi-Oh!.

## How well it scans

These are results on generated photos: card pictures from the data source, placed on backgrounds with tilt, glare, blur and noise. They are kinder than real life for artwork and harsher for small print. "Added" is the share that went into the batch without a review.

| Test set | Right name | Right printing | Added | Added wrongly |
|---|---|---|---|---|
| Magic, standard (320 cards) | 93.4% | 75.9% | 44.7% | 0 |
| Magic, batch locked to the right set | 94.7% | 93.1% | 71.6% | 0 |
| Magic, held like a phone (459) | 89.5% | 76.3% | 42.0% | 0 |
| Pokémon, English (200) | 76.0% | 70.5% | 46.5% | 0 |
| Pokémon, Japanese cards in a Japanese batch (40) | 77.5% | 72.5% | 5.0% | 0 |

With real Magic cards on an iPhone, the last full round (round 11, mid-November 2026) added about 86% of cards by itself in a batch locked to one set, and about 49% of a stack of mostly foil collector-booster cards with no lock. Everything else waited in Review; nothing is dropped.

The original goals were 98% of names and 95% of printings on clean, modern cards, at most 0.5% added wrongly, and under half a second a card. On clean modern Magic cards the names are there (about 99%), and the printings only with a set lock (about 97%; 73% without). Pokémon is at 92% and 87%. Speed on a real phone was never measured after the last changes.

## Do these first

1. **If the nightly build has stopped, restart it before merging anything.** See [Coming back after a long break](RUNNING-IT.md#coming-back-after-a-long-break).
2. **Scan 30 to 50 real Pokémon cards** with the debug log on ([checklist, part G](PHONE-TEST.md#g-pokémon)). Magic improved most from real logs, and Pokémon has had none. For Japanese cards, set the batch's Language to Japanese first.
3. **Run the speed test on a phone:** in a Magic batch, Scan → gear → Debugging → Run speed test → Copy result.
4. **Finish the round 12 phone test** ([checklist](PHONE-TEST.md)). It was set up on 2026-11-30 and stopped after a short run, so photo import, binder pages, special frames, offline use and the new design still need a phone.

## Decisions already made

So they don't have to be made again. The reasons are in [CLAUDE.md](../CLAUDE.md).

- **It costs nothing to run:** a static site, no server, no accounts, no paid services. All recognition happens on the user's device.
- **It isn't a collection manager:** no prices, portfolio or deck building.
- **A card is added by itself only at 0.9 confidence in the exact printing.** Every attempt to lower the bar let a wrong card through on some test set.
- **Pokémon data comes from TCGdex,** because it is open, needs no key and has Japanese and Korean cards. pokemontcg.io is English only.
- **No Japanese or Korean text recognition for now.** Each language model is over 1 MB more to download. Those cards are found by artwork and collector number.
- **Pokémon exports are general formats** (plain list, Pokémon TCG Live, Markdown, CSV), since no particular site was needed.
- **Interface changes are shown as pictures before they are built in.**
- **Help and known limits live in this repository, not in the app.** A Help sheet for the app was drafted and turned down on 2026-12-27.

## Loose ends

- **Test pictures are missing.** `tests/fixtures/real-scans/labels.json` has 179 labelled scans, but the pictures were never in git and the debug logs from rounds 7 to 11 were deleted. Only the labels, and the 15 pictures from the 30 November log if you still have it, are left. New debug logs rebuild the set: see [TESTLOG.md](../tests/eval/TESTLOG.md).
- **Exports were never imported into Moxfield, ManaBox, Deckbox or Archidekt's collection.** Their columns match real exports from those sites, and Archidekt's deck importer was tried. See the table in [CLAUDE.md](../CLAUDE.md) under "Export formats".
- **There is no license file.** Until one is added, nobody else may reuse the code.
