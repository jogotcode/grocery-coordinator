import { Link } from 'react-router'
import { toBuyCount } from '../../../shared/recipes.js'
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

export function Recipes() {
  const { data, problem } = useList()
  const { recipes, error } = useRecipes()

  return (
    <Shell active="recipes" tiles problem={problem}>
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
          <li key={recipe.id}>
            <Link className="card-link" to={`/recipes/${recipe.id}`}>
              <span className="card-picture"><RecipePicture recipe={recipe} items={data?.items ?? []} /></span>
              <span>
                <span className="card-name">{recipe.name}</span>
                <span className="card-note">{summary(recipe, data?.items)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  )
}
