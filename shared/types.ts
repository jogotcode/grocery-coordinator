export interface User { id: string; name: string; email: string }
export interface Member { id: string; name: string; joinedAt: string; isFounder: boolean }
export interface Household { id: string; name: string; code: string; members: Member[] }
export interface Section { id: string; name: string }
export interface Item { id: string; name: string; quantity: number; sectionId: string | null; photoUrl: string | null }
export interface Me { user: User; household: Household | null }
export interface ListData { sections: Section[]; items: Item[] }
export interface NewItem { name: string; quantity: number; sectionId: string | null }
/** Something added before, for adding again. */
export interface Addition { name: string; sectionId: string | null; photoUrl: string | null }
