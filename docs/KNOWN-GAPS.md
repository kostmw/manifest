# Known gaps and ideas

What doesn't work, why, and what could change it. The short version for users is in the app, under Help.

_Last checked 2026-12-27._

## Every game

| Gap | Why | What could fix it |
|---|---|---|
| **Foil, reverse holo and condition aren't recognized.** Each card gets what the batch settings say. | Shine looks like glare to a camera, and wear needs a close look. | Foil might be told from how the shine moves between live frames. Untested. |
| **Printings that look the same go to Review,** or need a set lock. | The artwork is identical, and only small print differs. | Locking the batch to its sets already fixes most of it. |
| **Dark-bordered cards on a dark surface are missed.** | The card's edge can't be seen, and detection stops at the frame line. | A small trained card detector instead of edge finding. Until then: a light, plain background. |
| **Glare from a phone's flashlight hides artwork.** | A blown-out spot has no picture left in it. Small spots are painted over, large ones can't be. | Combining several frames as the glare moves. |
| **An identical copy put straight on top isn't counted.** | It looks like the same card still lying there. | Tap **+1**, or take the first card away. A switch to count it exists (Scan → gear) and was never tuned on real copies. |
| **Two touching cards alone in a photo read as one.** | Side by side they have almost exactly one card's shape, and there is no other card in the photo to compare their size with. | Trying a split when the single outline names no card. |
| **Candidate pictures need a connection.** | Only card data is kept offline, not the pictures, which would be gigabytes. | Keeping the small pictures of cards already seen. |
| **Speed on a phone was never measured** after the last changes. In a slowed-down desktop browser a read took about half a second, and up to 3 seconds for a title that reads badly. | No phone was available to test with. | Run the speed test (Scan → gear → Debugging). If it is slow, the extra title readings are the first thing to trim. |
| **The bar for adding cards by itself (0.9) can't be tuned further yet.** | The generated photos show one wrong card at 0.85, and the pictures from real tests are gone. | New debug logs from real cards. |

## Magic

| Gap | Why | What could fix it |
|---|---|---|
| **Promos and The List's reprints** are shown beside the normal printing and never picked by themselves. | Same artwork, same text. Only a stamp, a ★ or a tiny symbol differs. | A detector for those marks. |
| **Cards in other languages** are matched to the English printing. The batch's Language setting is what ends up in the list. | The index holds one printing per card: Scryfall's `default_cards`. | Building from `all_cards`, with the language code the scanner already reads. The index would grow several times over. |
| **Old cards** (before 2003) carry no collector number. | It wasn't printed. The artwork decides. | Nothing planned. |
| **Split, flip and battle cards** may not read by name. | Their titles run sideways or sit in the middle. | A title area per layout. |
| **Special frames** (borderless, extended art) are added less often than normal ones. | Their edges fade into the background, so detection takes a piece of the card. | Most of it was fixed in M5. Real tests should say what is left. |

## Pokémon

| Gap | Why | What could fix it |
|---|---|---|
| **Never tried with real cards.** | It was tuned on generated photos only. | [Part G of the phone test](PHONE-TEST.md#g-pokémon), with the debug log on. This matters more than anything else on this list. |
| **Korean cards can hardly be found.** | TCGdex has 239 Korean cards in three sets (SV4K, SV4M, SV5K), none with pictures. | More Korean cards at TCGdex, or a second source. |
| **Most Japanese cards can't be told by their artwork.** | TCGdex has pictures for 4,010 of 13,361 Japanese cards. | A Japanese card without a picture is usually found as the English card with the same artwork. A second picture source would fix it. |
| **The language has to be set by hand.** | A Japanese card and its English twin share their artwork, and the text reader knows only Latin letters. | Reading the language from the set code, or a Japanese and Korean text model (over 1 MB more to download each). |
| **Set numbers read on only about a third of modern cards.** | Bold italic digits at about 12 pixels high: 0 reads as 9 or 6, and 1 as 7. | A small digit reader trained on this typeface. |
| **Energy cards** are named 3 times in 10. | Little text, and much the same artwork from set to set. | Matching on the energy symbol. |
| **First editions and stamped promos** aren't separate printings. | Left out of the index on purpose, to start simple. | TCGdex has the data: `firstEdition` and `wPromo` in each card's variants. |
| **The speed test has no Pokémon cards.** | The game adapter's `speedCards` list was never filled in. | Add a dozen printings to `app/src/games/pokemon/adapter.ts`. |

## Yu-Gi-Oh!

Being built. This section is filled in when it ships.

## Exports

- Nobody has imported Manifest's own files into Moxfield, ManaBox, Deckbox or Archidekt's collection yet. The columns match real exports from those sites.
- Deckbox has no etched finish, and it may reject some set names, mostly token sets.
- Whether Moxfield calls simplified Chinese "Chinese" or "Simplified Chinese" is unconfirmed.
- Moxfield and Deckbox are the likeliest to pick another printing on import, so check the set and number there.

## Running the project

- **The nightly build stops by itself** about 60 days after the last commit, because GitHub pauses scheduled jobs in quiet repositories. The site stays up with its last card data. See [Running it](RUNNING-IT.md#coming-back-after-a-long-break).
- **Pull requests show no checks.** The tests run only after a merge to `main`, where a failure stops the deploy. Run them locally first.
- **TCGdex publishes no rate limit and no terms for its pictures.** The build is slow and caches everything, but this could change without notice.

## Ideas, roughly by value

1. **Keep the nightly build alive** without commits: a last step in `build-index.yml` that calls GitHub's "enable workflow" API might reset the pause. Untested.
2. **Run the tests on pull requests,** not only after a merge: move the `verify` job of `deploy.yml` into its own workflow.
3. **A trained card detector** (a small model run in the browser). It would help with dark borders, touching cards, busy tables and binder pages all at once. This is the largest single gain left in recognition.
4. **Artwork matching with a small image model** (MobileCLIP was considered) to re-rank close candidates. It costs a larger download.
5. **Reading Japanese and Korean titles,** as an optional download for those who need it.
6. **Magic printings in other languages,** from Scryfall's `all_cards`, also as an optional download.
7. **More games.** Lorcana, One Piece and Flesh and Blood print clear set codes, so they would suit the scanner. [How it works](HOW-IT-WORKS.md#adding-a-game) lists the steps.
