# Phone test checklist

What to try with real cards, and what should happen. Parts are independent, so do the ones you have cards for. Parts A to F come from round 12, which was set up on 2026-11-30 and stopped after a short run.

**Before you start**

1. Open the Home Screen app, and tap **Reload** if it says an update is ready.
2. Scan → gear → Debugging → **Clear debug log**, then turn on **Record a debug log** with **Include card pictures**.
3. Start a new batch for the test (Batch → ⋯ → New batch), and set its language and sets.

**When you're done:** resolve the cards in Review, because your answers are what make the log useful. Then **Share debug log**, keep the file, and note what the log can't show: sounds, layout, slowness. A tally helps: cards fed, added, reviewed, undone.

## A. Counting live

| Do | Expect |
|---|---|
| Put a card down, wait for the beep, then reach over it 3 or 4 times without lifting it | Counted once |
| Take the card out so the empty surface shows for a second, then put an identical copy in | Counted: 2 in the batch |
| Drop an identical copy straight on top | Not counted. Tap **+1** and it goes up by one |
| Gear → "Count a copy put straight on top (testing)" on. Cover the card with your hand, then lay a copy slightly off. Separately, nudge a card | The copy counts and the nudge doesn't. Turn the switch off again |
| With a card lying there, go to Batch and back to Scan | The count doesn't move |
| Turn the flashlight on and off over a card | No extra count |

## B. Foils and Review

| Do | Expect |
|---|---|
| Feed 15 to 20 foils, some borderless or extended-art, with no set lock | Each is picked up lying flat. Clear titles are added, and the rest wait with a sensible guess |
| Open Review. Tick some rows, mark one **✗ Wrong**, then **Add N cards** | The ticked rows and the right ones go in together, and the wrong one stays. Undo puts them all back |
| Open a card, and double-tap **Add** | One card is added, not two |
| In Batch, remove a row, then Undo | It comes back |

## C. Importing photos

| Do | Expect |
|---|---|
| Take about 10 photos of single cards and one of something else, then Import photos | Cards are added or sent to Review, and the other photo is listed as having no card |
| Import full 12 and 48 megapixel photos | They are read, and the app doesn't reload itself |
| Import 100 to 300 photos. Pause, resume, switch tabs, lock the phone for 30 seconds | It carries on each time |
| Swipe the app away halfway, reopen, and pick the same photos | The ones already read are skipped |

## D. Binder pages and table spreads

| Do | Expect |
|---|---|
| Scan a photo of a 3×3 page, straight on | "Found 9 cards in the photo", with one sound |
| The same with an empty pocket | 8 cards. The pocket is never added as a card |
| A page with the outer cards cut off by the edge | Cut-off cards are never added without a review |
| Two photos of the same page in one import | The second is flagged, with "Take them out" and "Keep them" |
| 6 to 12 cards on a table: in rows, touching, scattered, on a dark surface | Note any missed, and any two read as one |

## E. Special frames

| Do | Expect |
|---|---|
| Borderless and extended-art cards, live, locked to their set | At least named in Review, never junk |
| The same without a lock | Check the printing that was added: versions share artwork, and only the number tells them apart |

## F. Offline and speed

| Do | Expect |
|---|---|
| Wait for "ready offline" in the footer, turn on airplane mode, close and reopen the app, scan | Scanning, Review and exports work. Candidate pictures are missing |
| Remove the app from the Home Screen, add it again, open it once online, then go offline | The same |
| In a Magic batch: gear → Debugging → **Run speed test** → Copy result | Keep the result. The goal is under 500 ms a read, and 60 cards a minute |

## G. Pokémon

Never done yet. Use a Pokémon batch and 30 to 50 cards.

| Do | Expect |
|---|---|
| Modern English cards (Scarlet & Violet or later), live | On generated photos about 9 in 10 were named, and 7 in 10 added by themselves |
| The same cards with a set lock | More added |
| Reverse holos, with "All reverse holo" on | Named like the plain card, with the finish set |
| Full-art and illustration cards, Trainers, Energy | Note which are named. Energy is known to be weak |
| "ex", "V" and "VMAX" cards | Told from the plain card of the same name by the artwork, or sent to Review |
| Older cards, with the number at the bottom right | Found by name and artwork |
| Japanese cards, with the batch's **Language set to Japanese** first | Named by their English name. Most wait in Review |
| Korean cards, if you have any | Mostly not found: the card data barely has them |

## H. Yu-Gi-Oh!

Never done yet. Use a Yu-Gi-Oh! batch and 30 to 50 cards printed in English.

| Do | Expect |
|---|---|
| Modern cards with a set code under the picture, live | On generated photos about 9 in 10 were named, and 6 in 10 added by themselves |
| The same cards with a set lock | More added, and the right printing more often |
| Look at the rarities in Batch | Each card has the lowest rarity its code comes in. Editing a card offers the others |
| Turn on **Highest rarity** in the batch's settings and scan a foil | It gets the highest rarity its code comes in |
| Open a card in Review whose code comes in several rarities | A Rarity list, and the choice is kept in the batch |
| Link and Pendulum Monsters, whose code stands elsewhere | Note whether the right printing comes first |
| Xyz, Fusion and Synchro Monsters, and shiny names | Named less often than ordinary cards. Note which |
| A French, German, Italian, Spanish or Portuguese card | Found as the English card by its artwork, mostly in Review |
| Export the deck file (`.ydk`) and the YGOPRODeck collection CSV, and import them where you use them | Never tried. Note any card or column that is refused |
| Airplane mode | Scanning works. Card pictures are missing |
