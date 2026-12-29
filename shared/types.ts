export interface User { id: string; name: string; email: string }
export interface Member { id: string; name: string; joinedAt: string; isFounder: boolean }
export interface Household { id: string; name: string; code: string; members: Member[] }
export interface Section { id: string; name: string }
export interface Item { id: string; name: string; quantity: number; sectionId: string | null; photoUrl: string | null }
export interface Me { user: User; household: Household | null }
export interface ListData {
  sections: Section[]
  items: Item[]
  news: ShopNews | null
  /** Cleaned receipt text -> item id; null: its match was taken off, so it is matched only by hand. */
  receiptNames: Record<string, string | null>
}

export interface Purchase { id: string; store: string; boughtOn: string /* YYYY-MM-DD */; quantity: number; unitCents: number }
/** `purchases` is newest first, at most 50. */
export interface ItemPurchases { best: Purchase | null; last: Purchase | null; purchases: Purchase[] }
export interface ShopLine { itemId: string | null; name: string; photoUrl: string | null; quantity: number; bought: number }
/**
 * got: quantity = number bought.
 * needed: quantity = still needed, bought = bought in this shop (0: "Not on receipt").
 */
export interface Shop { id: string; byName: string; /** Whether the caller is the shopper. */ mine: boolean; store: string; boughtOn: string; got: ShopLine[]; needed: ShopLine[] }
export interface ShopNews { id: string; byName: string; got: number; needed: number }

export interface NewItem { name: string; quantity: number; sectionId: string | null }
/** Something added before, for adding again. */
export interface Addition { name: string; sectionId: string | null; photoUrl: string | null }

export interface Ingredient { name: string; amount: string }
export interface Recipe { id: string; name: string; photoUrl: string | null; ingredients: Ingredient[]; steps: string[]; version: number }
