# Owner's four changes, then receipts, prices and finished shops: design

Builds on `2026-12-27-shared-household-list-design.md`; where they differ, this one wins. Global Constraints of the 2026-12-27 plan still hold, except the color rule, which now also allows the outline colors below. Screens: `docs/design/{Scan,Receipt,Notification,Shop,Item}.html`.

## Part A: the owner's words (2026-12-28) and how they are read

**A1. "Items should be a consistent size on all screens, it shouldn't be a square on one and a rectangle on another."**
- An item picture is always a square, on every screen and at every window width: items, one section, add, item, scan results and shop summary.
- A grid tile is the same size on a phone and a computer: about 100 px wide, never over 120. A phone fits three to a row. A computer does not stretch them: section boxes sit side by side, each three tiles wide. The opened section screen fits as many tiles to a row as there is room for.
- The black open tile takes exactly the space of the closed one.
- The large picture on the item page is a square too, centered.

**A2. "In the add items page you should be able to press a plus button to add another item and not have to add an item one at a time."**
- The add page has a "To be added" group. The plus button "Add another" puts the filled-in item there and clears the form, keeping the section. The group is a normal tile grid; tapping a number gives minus and plus, and minus at 1 takes the item out.
- One button, "Add to household", saves everything in the group at once (the owner's words: "they press the add to household button and it adds all the items"). With more than one item it shows the count: "Add 3 items to household". A filled-in form that was not queued yet is included. With nothing filled in or queued it is disabled.
- The queue survives leaving the page and coming back while the app is open.

**A3. "Each section should have an outline around it with padding and it's a color not the same as its neighbors."**
- Each section is a box with a 2 px colored outline, rounded corners and padding. Six muted colors in this order: `#49586B` slate, `#A8894F` brass, `#3F6654` bottle green, `#7D3F56` mulberry, `#B0694C` clay, `#3E6C86` harbor. The section's place in the list picks the color, so sections next to, above or below each other always differ, also side by side on a computer (at most four boxes to a row).
- The opened section screen uses the same color for its box.

**A4. "In the add section there should be a frequent additions section at the bottom they can click on and it adds it to the to-be-added group."**
- "Frequent additions" is the last group on the add page: up to nine tiles, most often added first, then most recent. A tap adds the item with quantity 1 and its usual section to "To be added"; it then leaves the frequent group until it is taken out again.
- Every addition counts, by name ignoring case and extra spaces. Items already in a household count once. Removing an item from the household keeps it in the frequent group. Without any history the group is not shown.

**Follows from A2 and A4:** adding a name the household already has raises that item's quantity (to at most 999) instead of making a second tile. It keeps its section.

## Part B: step 3 of the approved plan

- **Scan** is a third tab. "Take photo" opens the camera, "Upload a photo instead" the photo library. The photo is read on the device by tesseract.js; it is not uploaded or kept. Its files are served by the app itself and loaded only when needed. While reading, a progress sentence shows. If nothing can be read, the person can try again or type the lines in.
- **Check your receipt**: store and date can be edited. Matched items show as tiles with price and "2 bought, 1 left". Tapping a match changes how many were bought, its price, or which item it is, or takes it off. Lines that match nothing are listed below with "Add it", which also counts them as bought, and can be matched to an item by hand. Nothing changes until "Finish shop".
- **How many were bought**: the number on the line; else how often the line repeats; else, for something sold by weight, all that was needed; else 1.
- **Finish shop** lowers each quantity, never below 0, and records the purchases, all or nothing. Sending it twice counts once.
- A line the person matched by hand is remembered for the household, so the same receipt text matches by itself next time.
- **Prices** are kept per piece, in cents: the line's price divided by the number bought. The item page shows "Best price", "Last bought" and "Past purchases" as designed, newest first. The best price is the lowest; a tie goes to the newer one.
- **Shop finished**: the other members see the black banner "Jordan finished a shop" with what was bought and what is still needed, within 5 seconds while the app is open, or when they next open it, until they open or close it. It leads to the summary with "Got" and "Still needed".
- **Later, with hosting**: a notification on a locked phone needs the app's server online, so it is not in this step. The try-out keeps everything on the phone and has no other members; it shows the summary to the shopper.
