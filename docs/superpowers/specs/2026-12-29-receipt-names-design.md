# Receipt names: design

Owner, after using scanning with real receipts (2026-12-29): "the user's label for an item may not be the same as what they call it in the receipt" and "Take a user name like cranberry juice and read a receipt's code name cran juice and now they're the same item."

**Done when:** a shortened receipt name finds the household's item on the first scan, and a name that can't be worked out is one tap away from the right item, and known from then on.

## How stores shorten names
From published guides with real lines (getpantry.app, duneed.app, sorayli.com, cartencore.com, and a blog decoding a Costco receipt):
- vowels go first: `WHL MLK`, `CHKN BRST`, `SRDGH BRD`, `BNNS`, `ENRGY DRNK`, `KRGD IR BTR`;
- words are cut off: `CRAN JUICE`, `DICED TOM`, `ORG CILANT`, `LEM PEP`, `CHK NUG`;
- words run together, the brand too: `BNLS CKNTHIG`, `KSPARMREGGIA`, `VIC2PKSAUCE`;
- the brand comes first, as initials: `GV`, `KS`, `GG`; sizes last: `1G`, `14.5Z`, `6RL`;
- one code can mean different things: `ORG` is organic or original, `CHK` chicken or chuck;
- names are 12 to 24 characters, so a word may be missing: `THN SLD BRST` doesn't say chicken.

## Matching
A fixed list of abbreviations can't keep up, so the household's own item names are the dictionary: a receipt word stands for an item's word if it can be a shortening of it.
- **Shortening:** same first letter, letters in the same order, and either a cut-off start of at least 3 letters (`cran`, `cilant`) or mostly the consonants (`mlk`, `srdgh`, `bnns`). Known short forms that break this rule stay in the list (`oj`, `pb`, `ckn`).
- **A receipt word that is itself another thing is not a shortening:** `butter` is not buttermilk, `water` not watermelon, `corn` not cornflakes, `ham` not hamburger buns, `egg` not eggplant, `pea` not peanut, `straw` not strawberry unless nothing else fits. A list of common whole food and household words decides.
- **Run-together words** are split when all of it is accounted for.
- **Sure:** every word of the item is found and what is left over are brands, sizes and descriptions, and no other item fits as well. It is matched, as now.
- **Likely:** the item fits partly (a word of either is unaccounted for), or several fit. It is not matched, but offered.
- A name remembered for the household always wins. A wrong match is still worse than none.

## On "Check your receipt"
- A match made through a shortening shows the receipt's own words under the tile, so it can be checked: "CRAN JCE".
- A line that is only likely shows up to three items as buttons: "Is this one of yours?" with item name and picture, next to "Add it" and "Match to an item". One tap matches it.
- Every match made or corrected by hand, a suggestion included, is remembered for the household when the shop is finished (as before), including on "Add it": the new item takes a readable name the person can edit, and the receipt's words are remembered for it.
- Taking a wrong match off, or changing it to another item, also counts: the same receipt text does not go back to the wrong item next time.
- "Match to an item" lists the likeliest items first, then the rest by name.
- "Add it" proposes a readable name, spelled out where the short forms are known: "Whole milk" for `WHL MLK 1G`.
