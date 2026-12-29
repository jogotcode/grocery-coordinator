# Shopping API contract (Part B)

```ts
// shared/types.ts
export interface Purchase { id: string; store: string; boughtOn: string /* YYYY-MM-DD */; quantity: number; unitCents: number }
export interface ItemPurchases { best: Purchase | null; last: Purchase | null; purchases: Purchase[] /* newest first, at most 50 */ }
export interface ShopLine { itemId: string | null; name: string; photoUrl: string | null; quantity: number; bought: number }
export interface Shop { id: string; byName: string; mine: boolean; store: string; boughtOn: string; got: ShopLine[]; needed: ShopLine[] }
// got: quantity = number bought. needed: quantity = still needed, bought = bought in this shop (0: "Not on receipt").
export interface ShopNews { id: string; byName: string; got: number; needed: number }
// ListData gains: news: ShopNews | null; receiptNames: Record<string, string | null>
// /* cleaned receipt text -> item id; null: a match that was taken off, so the text is never matched by itself */

// shared/receipt.ts (pure)
export interface ReceiptLine { text: string; quantity: number | null; weighed: boolean; cents: number }
export interface Receipt { store: string; boughtOn: string | null; lines: ReceiptLine[] }
export function parseReceipt(text: string, today: string): Receipt
export function cleanReceiptText(text: string): string
export interface Match { line: ReceiptLine; itemId: string | null; bought: number
  also?: string[] /* other receipt names in this line */; likely?: string[] /* up to 3 item ids for an unmatched line */
  shortened?: true /* matched through a shortened name */ }
export function matchReceipt(lines: ReceiptLine[], items: Item[], receiptNames: Record<string, string | null>): Match[]

// shared/receiptNames.ts (pure)
export function findItems(texts: string[], items: { id: string; name: string }[]): { itemId: string | null; likely: string[]; shortened: boolean }[]
export function readableName(text: string): string /* "WHL MLK 1G" -> "Whole milk" */
```

| Route | Body | Result |
| --- | --- | --- |
| `POST /api/shops` | `{requestId: uuid, store, boughtOn, lines: [{itemId, bought, cents, receiptText?}], added: [{name, bought, cents, receiptText?}], rejected?: [receiptText]}` | 201 `Shop`; the same `requestId` again returns the first result with 200 and changes nothing |
| `GET /api/shops/:id` | | `Shop`; another household's is 404 |
| `POST /api/shops/:id/seen` | | 204 |
| `GET /api/items/:id/purchases` | | `ItemPurchases` |

- `cents` is the line's total, 0 to 1,000,000; `unitCents` = round(cents / bought). `bought` is 1 to 999. Store is 1 to 60 characters. At most 200 lines in all; at least one.
- `added` items are created with quantity 0 if the household has no item of that name, else counted against it. They count as bought.
- The same item twice in one shop is one purchase: sums of `bought` and `cents`.
- `receiptText` in `lines` is sent only for a match the person made by hand, a suggestion taken included; in `added` for every line of the receipt that becomes an item, and it is remembered for that item. It is cleaned with `cleanReceiptText`; the latest choice wins.
- `rejected` (at most 200) holds the receipt texts whose automatic match was taken off. They are remembered without an item (`null` in `receiptNames`) until matched by hand; a `receiptText` in the same request wins. Removing an item forgets the texts remembered for it, not these.
- `mine` says whether the caller is the shopper.
- Items a shop creates count in the history of additions.
- A shop is a snapshot: later changes or removals do not alter its names and numbers. Removing an item deletes its purchases; leaving a household keeps the shop under the shopper's name as it was.
- `news` is the newest shop by someone else that the caller has not seen, since they joined, at most 7 days old. Seeing a shop also covers older ones.
- Quantities change in one transaction with one `UPDATE ... GREATEST(0, quantity - bought)` per item, locking items in id order so two shops at once cannot deadlock.
