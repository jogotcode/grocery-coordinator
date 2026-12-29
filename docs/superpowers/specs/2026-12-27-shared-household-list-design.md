# Shared household list: design

Source: the owner's approved "Household grocery app plan", step 2, and the approved screens in `docs/design/*.html` (open in a browser at 390 px wide; `Computer.html` at 1280 px).

**Why:** a household shares one list of what it needs, so anyone can see and change it.
**Done when:** two people can join one household and see each other's changes.

## Approach
Picked by the owner: web app first, native iPhone/Android app later. So the server is a plain JSON API any client can use, and the web client is phone-first and installable. A native app first was rejected for now because joining by link without an app store lets the household test sooner.

## Behaviour
- Sign up with name, email and password (8+ characters); sign in; sign out.
- Start a household by name, or join one with a 6-character code or a link `/join/<CODE>`. Opening a link while signed out leads through sign-up or sign-in and then into the household. One household per person at a time. A person can leave; when the last member leaves, the household and its items are deleted, and the UI says so before confirming.
- Members screen: picture grid of initials, invite code, Share link, Copy code.
- Items screen: every section is a three-per-row picture grid with name and quantity, at most four rows high; further items are on pages beside it, swiped sideways (or turned with previous and next buttons on a wide screen or with a mouse), with dots showing the page. Tapping the picture opens the item. Tapping the number turns the tile black with minus and plus buttons. Tapping a section heading opens that section alone, with all its items.
- Quantity never goes below 0. An item at 0 stays in the grid; only "Remove item" deletes it.
- Add an item: name, quantity (starts at 1), section chips, "New section", optional photo.
- Item screen: picture, name, section, quantity, Change photo, Move to section, Remove item.
- Pictures: a photo the member adds, else a built-in drawing matched from the name, else the item's first letter on the same tile.
- Items with no section show last under "No section". A new section cannot take that name.
- Another member's change appears within 5 seconds while the app is open.

## Not in this step
Prices, purchases, receipts, notifications, recipes, ordering. Their tabs and blocks (Scan, Recipes, Best price, Last bought, Past purchases) are left out until they work. Password reset needs an email service, so it is also left out.
