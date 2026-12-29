import { memo } from 'react'
import { Link } from 'react-router'
import { matchItem, toBuyCount } from '../../../shared/recipes.js'
import type { Item, Recipe } from '../../../shared/types.js'
import { RecipePicture } from '../components/RecipePicture.js'
import { useList } from '../list.js'
import { useRecipes } from '../recipes.js'
import { buttonClass, ErrorText, Heading, Icon, Shell } from '../ui.js'

/** "4 ingredients, 2 to buy"; the second half waits for the household list. */
function summary(recipe: Recipe, items: Item[] | undefined) {
  const count = recipe.ingredients.length
  const all = `${count} ${count === 1 ? 'ingredient' : 'ingredients'}`
  if (!items) return all
  const toBuy = toBuyCount(recipe.ingredients, items)
  return `${all}, ${toBuy ? `${toBuy} to buy` : 'all at home'}`
}

const NONE: Item[] = []

interface CardProps { recipe: Recipe; items: Item[]; note: string }

/** The household's photos a card shows. */
const photos = ({ recipe, items }: CardProps) =>
  recipe.ingredients.slice(0, 2).map((one) => matchItem(one.name, items, one.amount)?.photoUrl).join(' ')

/** Drawn again only when it would look different, so that a long grid stays quick to check. */
const Card = memo(function Card({ recipe, items, note }: CardProps) {
  return (
    <li>
      <Link className="card-link" to={`/recipes/${recipe.id}`}>
        <span className="card-picture"><RecipePicture recipe={recipe} items={items} /></span>
        <span>
          <span className="card-name">{recipe.name}</span>
          <span className="card-note">{note}</span>
        </span>
      </Link>
    </li>
  )
}, (a, b) => a.recipe === b.recipe && a.note === b.note && photos(a) === photos(b))

export function Recipes() {
  const { data, problem } = useList()
  const { recipes, error } = useRecipes()

  return (
    <Shell active="recipes" problem={problem}>
      <div className="title-row">
        <Heading>Recipes</Heading>
        <Link className="icon-button icon-filled phone-only" to="/recipes/new" aria-label="Add a recipe">
          <Icon name="plus" />
        </Link>
        <Link className={`${buttonClass('primary')} title-button computer-only`} to="/recipes/new">Add a recipe</Link>
      </div>
      <ErrorText>{error}</ErrorText>
      {recipes?.length === 0 && (
        <div className="empty">
          <p className="empty-text">Save what you cook: the ingredients and the steps. One tap puts what is missing on the household list.</p>
          <Link className={buttonClass('primary')} to="/recipes/new">Add a recipe</Link>
        </div>
      )}
      <ul className="cards">
        {recipes?.map((recipe) => (
          <Card key={recipe.id} recipe={recipe} items={data?.items ?? NONE} note={summary(recipe, data?.items)} />
        ))}
      </ul>
    </Shell>
  )
}
