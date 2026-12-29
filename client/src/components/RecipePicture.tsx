import { matchItem } from '../../../shared/recipes.js'
import type { Item, Recipe } from '../../../shared/types.js'
import { ItemPicture } from '../pictures.js'

/** The recipe's photo, else the pictures of its first two ingredients. */
export function RecipePicture({ recipe, items }: { recipe: Recipe; items: Item[] }) {
  if (recipe.photoUrl) return <img src={recipe.photoUrl} alt="" />
  return (
    <span className="pair" aria-hidden="true">
      {recipe.ingredients.slice(0, 2).map((one, place) => (
        <span key={place}>
          <ItemPicture item={{ name: one.name, photoUrl: matchItem(one.name, items, one.amount)?.photoUrl ?? null }} />
        </span>
      ))}
    </span>
  )
}
