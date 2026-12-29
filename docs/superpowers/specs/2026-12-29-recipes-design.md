# Recipes: design

Step 4 of the approved plan. Owner's words: "add a section where users can save ingredients for recipes with the recipes instructions" and "Every section should be a grid of items too". Approved screens: `docs/design/{Recipes,Recipe}.html`. Global Constraints of `docs/superpowers/plans/2026-12-27-shared-household-list.md` hold, with the changes in the 2026-12-28 spec (square pictures, same size on every screen, outline colors).

**Done when:** a member saves a recipe with ingredients and instructions, the others see it, and one tap puts what is missing on the household list.

## Behaviour
- **Recipes** is a tab between Scan and Members. It shows a grid of recipe cards: picture, name, "4 ingredients, 2 to buy" or "all at home". Pictures are squares of one size on every screen: two to a row on a phone, as many as fit on a computer. The picture is the recipe's photo, else the pictures of its first two ingredients. The plus button adds a recipe. With no recipes, a sentence says what they are for.
- **A recipe** shows its picture, name, ingredients as the standard item tiles with the amount beside the name, and numbered instructions. Edit and Remove (asks first) are there too.
- **State of an ingredient**, by name in the household list:
  - quantity above 0: "On the list";
  - quantity 0: "At home", because it was bought or marked down;
  - not in the household: "To buy".
  "To buy" and "On the list" both count as "to buy" on the card. Names match ignoring case, extra spaces, and singular or plural. Size and preparation words are ignored too ("2 large eggs" is Eggs, "chopped fresh parsley" is Parsley), except where they make it another thing ("dried", "canned", "crushed tomatoes").
- Tapping an ingredient that is "At home" makes it "To buy" for this visit, and back, because only the person knows what is in the cupboard. This changes nothing on the household list by itself.
- **"Add what's missing to the list"** adds every "To buy" ingredient at once. A plain number is the quantity ("2" eggs adds 2); an amount with a unit ("1 cup") adds 1. The same ingredient twice is summed, then fractions round up. A range ("2-3") uses the upper number. They go to the section they had before, else no section. Then the screen says how many were added and links to the items. With nothing "To buy" the button is off and reads "Nothing missing". A lost answer follows the "Try again" rule, so nothing is added twice.
- **Adding and editing a recipe:** name, optional photo, ingredients, instructions. An ingredient has a name and an optional amount; the plus button "Add another" puts it in the grid of ingredients, as on the add page; tapping one there edits or removes it. Names of household items are suggested while typing. Pasting several lines ("2 cups flour") makes one ingredient of each. Instructions are one text, one step to a line; typed numbers at the start of lines are dropped. What is typed is kept when the person leaves the page and comes back.
- Any member can add, edit and remove recipes. If someone else changed the recipe meanwhile, saving says so, keeps what was typed, and offers to load theirs or save over it.
- Other members see a new or changed recipe within 5 seconds while a recipe screen is open.
- The try-out does the same on the phone, and starts with one sample recipe, "Banana pancakes". People with an existing try-out list get it once too.

## Limits
Name 1 to 80 characters; 1 to 50 ingredients (name as item names, amount up to 20 characters); up to 50 steps of up to 500 characters, none is allowed; 200 recipes in a household; photos as for items.

## API
```ts
export interface Ingredient { name: string; amount: string }
export interface Recipe { id: string; name: string; photoUrl: string | null; ingredients: Ingredient[]; steps: string[]; version: number }
```
| Route | Body | Result |
| --- | --- | --- |
| `GET /api/recipes` | | `{recipes: Recipe[]}`, by name |
| `POST /api/recipes` | `{requestId, name, ingredients, steps}` | 201 `Recipe`; the same `requestId` again returns that recipe with 200 |
| `PUT /api/recipes/:id` | `{version, name, ingredients, steps}` | `Recipe`; another version is 409 `changed` and changes nothing |
| `DELETE /api/recipes/:id` | | 204 |
| `PUT`, `GET /api/recipes/:id/photo` | as item photos | as item photos; `version` stays |

Adding what is missing uses `POST /api/items/batch`. Matching, amounts and pasted lines are pure functions in `shared/recipes.ts`.

## Not in this step
Scaling servings, meal planning, importing from web pages, linking amounts to what is in the cupboard.
