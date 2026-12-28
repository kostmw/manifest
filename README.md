# Manifest

**Scan a stack, get a list.** Manifest is a free web app that reads trading cards with a phone's camera, a webcam or photos, and turns them into clean card lists. It runs in the browser: no account, no server, no fees, and the pictures of your cards never leave your device.

**Open it: <https://kostmw.github.io/manifest/>** (on an iPhone: Share, then "Add to Home Screen")

| Game | Search and lists | Scanning | Tried with real cards on a phone |
|---|---|---|---|
| Magic: The Gathering | ✅ | ✅ | ✅ eleven rounds, a twelfth started |
| Pokémon (English, Japanese, a few Korean) | ✅ | ✅ | ☐ not yet, only generated photos |
| Yu-Gi-Oh! (English) | ✅ | ✅ | ☐ not yet, only generated photos |

## Coming back to this project?

Start with **[Where we left off](docs/WHERE-WE-LEFT-OFF.md)**. If it has been more than a month or two, read [Coming back after a long break](docs/RUNNING-IT.md#coming-back-after-a-long-break) before you merge anything: the nightly card data will have stopped, and it has to be restarted in the right order.

| Document | What it answers |
|---|---|
| [Where we left off](docs/WHERE-WE-LEFT-OFF.md) | What is finished, what isn't, and what to do first |
| [Known gaps and ideas](docs/KNOWN-GAPS.md) | What doesn't work, why, and what could fix it or come next |
| [How it works](docs/HOW-IT-WORKS.md) | The parts of the app, how a card is recognized, where the code is |
| [Running it](docs/RUNNING-IT.md) | Local setup, tests, the nightly build, deploys, what to do when they break |
| [Phone test checklist](docs/PHONE-TEST.md) | What to try with real cards, and what should happen |
| [History](docs/HISTORY.md) | Every milestone and phone test, with the numbers before and after each change |
| [CLAUDE.md](CLAUDE.md) | The full specification and the rules for data sources: the briefing Claude reads |

## Try it locally

Node's version is in `.nvmrc` (26).

```bash
npm ci
npm run index:build -- --fingerprints none   # card data without pictures' fingerprints: a few minutes
npm run dev
```

Without fingerprints the scanner reads cards by their text only. [Running it](docs/RUNNING-IT.md) says how to get the full card data.

## Data and credits

Card data and pictures come from [Scryfall](https://scryfall.com) (Magic), [TCGdex](https://tcgdex.dev) (Pokémon) and [YGOPRODeck](https://ygoprodeck.com) (Yu-Gi-Oh!). Text is read with [Tesseract](https://github.com/tesseract-ocr/tesseract).

Manifest is unofficial fan content. It is not affiliated with, endorsed by, or sponsored by Wizards of the Coast, The Pokémon Company, or Konami.

The repository has no license file yet, so the code is public to read but not licensed for reuse.
