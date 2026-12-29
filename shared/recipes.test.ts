import { describe, expect, it } from 'vitest'
import {
  checkRecipe, ingredientState, matchItem, missing, parseIngredient, quantityFor, sameName, splitIngredients, stepsFrom,
  toBuyCount,
} from './recipes.js'

const item = (name: string, quantity: number, sectionId: string | null = null) =>
  ({ id: name, name, quantity, sectionId, photoUrl: null })

describe('matching ingredient names', () => {
  it('ignores case, extra spaces, and singular or plural', () => {
    for (const [a, b] of [
      ['Bananas', 'banana'], ['  Trash   bags ', 'trash bag'], ['Tomatoes', 'tomato'], ['Cherries', 'cherry'],
      ['Peaches', 'peach'], ['Boxes', 'box'], ['Glasses', 'glass'], ['Bay leaves', 'bay leaf'], ['Peas', 'pea'],
      ['Olives', 'olive'], ['Cookies', 'cookie'], ['Knives', 'knife'], ['Asparagus', 'asparagus'],
      ['Hummus', 'HUMMUS'], ['Molasses', 'molasses'], ['Eggs', 'egg'],
    ]) expect(sameName(a!, b!), `${a} = ${b}`).toBe(true)
  })

  it('does not call different things the same', () => {
    for (const [a, b] of [
      ['Peas', 'peach'], ['Rice', 'ric'], ['Rice', 'rices flour'], ['Oat milk', 'milk'], ['Butter', 'peanut butter'],
      ['Grapes', 'grap'], ['Cloves', 'clover'], ['Asparagus', 'asparagu beans'],
    ]) expect(sameName(a!, b!), `${a} != ${b}`).toBe(false)
  })

  it('finds the item: the exact name first, then one that is needed', () => {
    const items = [item('Egg', 0), item('Eggs', 2)]
    expect(matchItem('egg', items)?.name).toBe('Egg')
    expect(matchItem('EGGS', items)?.name).toBe('Eggs')
    expect(matchItem('tomato', [item('Tomatos', 0), item('Tomatoes', 1)])?.name).toBe('Tomatoes')
    expect(matchItem('flour', items)).toBeUndefined()
  })
})

describe('an amount as a quantity', () => {
  it('takes a plain number, rounded up', () => {
    for (const [amount, quantity] of [
      ['2', 2], ['12', 12], ['1.5', 2], ['1,5', 2], ['1/2', 1], ['½', 1], ['1 1/2', 2], ['2½', 3], ['3/2', 2],
      [' 4 ', 4], ['5000', 999], ['0', 1],
    ] as const) expect(quantityFor(amount), amount).toBe(quantity)
  })

  it('takes one for anything else', () => {
    for (const amount of ['', '1 cup', '2 cans', 'a pinch', 'to taste', '2-3 cups', '200g', '1/0', '1.000,5', '1 dozen']) {
      expect(quantityFor(amount), amount).toBe(1)
    }
  })
})

describe('splitting pasted lines', () => {
  it('parts the amount from the name', () => {
    for (const [line, name, amount] of [
      ['2 cups flour', 'flour', '2 cups'], ['1/2 tsp salt', 'salt', '1/2 tsp'], ['½ cup milk', 'milk', '½ cup'],
      ['3 eggs', 'eggs', '3'], ['salt', 'salt', ''], ['- 1 (14 oz) can tomatoes', 'tomatoes', '1 (14 oz) can'],
      ['• 200g sugar', 'sugar', '200g'], ['1 1/2 cups of water', 'water', '1 1/2 cups'],
      ['2 cloves garlic, minced', 'garlic, minced', '2 cloves'], ['3 cloves', 'cloves', '3'],
      ['a pinch of salt', 'salt', 'a pinch'], ['salt to taste', 'salt', 'to taste'],
      ['2-3 carrots', 'carrots', '2-3'], ['1 tbsp. olive oil', 'olive oil', '1 tbsp.'],
      ['1) 4 lemons', 'lemons', '4'], ['1 tin of beans', 'beans', '1 tin'], ['* 2 lb asparagus', 'asparagus', '2 lb'],
    ]) expect(parseIngredient(line!), line).toEqual({ name, amount })
  })

  it('leaves words alone that only look like units or numbers', () => {
    for (const name of [
      'asparagus', 'hummus', 'molasses', 'peas', 'grapes', 'lemons', '2% milk', '7up', 'a lemon', 'cans of worms',
      'all-purpose flour', 'T-bone steak',
    ]) expect(parseIngredient(name), name).toEqual({ name, amount: '' })
    expect(parseIngredient('4 grapes')).toEqual({ name: 'grapes', amount: '4' })
    expect(parseIngredient('2 green peppers')).toEqual({ name: 'green peppers', amount: '2' })
  })

  it('keeps the amount within 20 characters', () => {
    expect(parseIngredient('1 (14.5 ounce) package tofu'))
      .toEqual({ name: 'tofu (14.5 ounce)', amount: '1 package' })
  })

  it('makes one ingredient of each line that says anything', () => {
    expect(splitIngredients('2 cups flour\r\n\n  \n- \n3 eggs')).toEqual([
      { name: 'flour', amount: '2 cups' }, { name: 'eggs', amount: '3' },
    ])
    expect(splitIngredients(`${'x'.repeat(100)}`)[0]!.name).toHaveLength(80)
  })
})

describe('steps from the instructions', () => {
  it('takes one step to a line, without typed numbers or bullets', () => {
    expect(stepsFrom('1. Mash.\n2) Whisk.\n\n  Step 3: Cook. \n- Serve\n(5) Eat\n4.\n')).toEqual([
      'Mash.', 'Whisk.', 'Cook.', 'Serve', 'Eat',
    ])
  })

  it('leaves numbers that are part of the step', () => {
    const steps = ['2 minutes a side.', '1.5 cups of water go in.', '350°F for an hour.', '5 - 10 minutes, rest.']
    expect(stepsFrom(steps.join('\n'))).toEqual(steps)
  })
})

describe('what is to buy', () => {
  const items = [item('Bananas', 6, 'fruit'), item('Milk', 0, 'dairy'), item('Eggs', 0)]
  const ingredients = [
    { name: 'banana', amount: '2' }, { name: 'Milk', amount: '1 cup' }, { name: 'egg', amount: '2' },
    { name: 'Flour', amount: '1 1/2' }, { name: 'flour', amount: '1 cup' },
  ]

  it('says where each ingredient stands', () => {
    expect(ingredients.map((one) => ingredientState(one.name, items, new Set())))
      .toEqual(['On the list', 'At home', 'At home', 'To buy', 'To buy'])
    expect(ingredientState('milk', items, new Set(['Milk']))).toBe('To buy')
    expect(toBuyCount(ingredients, items)).toBe(3)
  })

  it('adds up what is missing, under the household\'s name and section, else the one it had', () => {
    const before = [{ name: 'flour', sectionId: 'pantry' }, { name: 'Milk', sectionId: 'old' }]
    expect(missing(ingredients, items, new Set(), before))
      .toEqual([{ name: 'Flour', quantity: 3, sectionId: 'pantry' }])
    expect(missing(ingredients, items, new Set(['Milk', 'Eggs']), [])).toEqual([
      { name: 'Milk', quantity: 1, sectionId: 'dairy' }, { name: 'Eggs', quantity: 2, sectionId: null },
      { name: 'Flour', quantity: 3, sectionId: null },
    ])
    expect(missing([{ name: 'Eggs', amount: '999' }, { name: 'egg', amount: '5' }], [], new Set(), []))
      .toEqual([{ name: 'Eggs', quantity: 999, sectionId: null }])
  })
})

describe('the limits of a recipe', () => {
  const good = { name: ' Soup ', ingredients: [{ name: ' Leeks ', amount: ' 2 ' }], steps: [' Boil. '] }
  const problem = (over: object) => {
    const checked = checkRecipe({ ...good, ...over })
    return 'problem' in checked ? checked.problem : null
  }

  it('trims what is kept', () => {
    expect(checkRecipe(good)).toEqual({
      recipe: { name: 'Soup', ingredients: [{ name: 'Leeks', amount: '2' }], steps: ['Boil.'] },
    })
    expect(problem({ steps: [] })).toBeNull()
  })

  it('refuses what is over them, with a sentence', () => {
    const one = good.ingredients[0]!
    for (const [over, message] of [
      [{ name: ' ' }, 'The recipe name must be 1 to 80 characters.'],
      [{ name: 'x'.repeat(81) }, 'The recipe name must be 1 to 80 characters.'],
      [{ ingredients: [] }, 'A recipe needs 1 to 50 ingredients.'],
      [{ ingredients: Array(51).fill(one) }, 'A recipe needs 1 to 50 ingredients.'],
      [{ ingredients: [null] }, 'A recipe needs 1 to 50 ingredients.'],
      [{ ingredients: [{ name: '', amount: '' }] }, 'The ingredient name must be 1 to 80 characters.'],
      [{ ingredients: [{ name: 'a\u0000', amount: '' }] }, 'The ingredient name must be 1 to 80 characters.'],
      [{ ingredients: [{ name: 'a', amount: 'x'.repeat(21) }] }, 'An amount can be up to 20 characters.'],
      [{ steps: Array(51).fill('a') }, 'A recipe can have up to 50 steps.'],
      [{ steps: ['x'.repeat(501)] }, 'Each step must be 1 to 500 characters.'],
      [{ steps: [' '] }, 'Each step must be 1 to 500 characters.'],
      [{ steps: 'Boil.' }, 'A recipe can have up to 50 steps.'],
    ] as const) expect(problem(over), JSON.stringify(over).slice(0, 80)).toBe(message)
    expect(checkRecipe(null)).toHaveProperty('problem')
    expect(problem({ ingredients: Array(50).fill(one), steps: Array(50).fill('x'.repeat(500)) })).toBeNull()
  })
})

describe('many recipes against a long list', () => {
  it('is quick enough for every poll', () => {
    const items = Array.from({ length: 150 }, (_, n) => item(`Thing number ${n}`, n % 2))
    const recipes = Array.from({ length: 200 }, (_, r) =>
      Array.from({ length: 12 }, (_, n) => ({ name: `ingredient ${r} ${n}`, amount: '1' })))
    const before = performance.now()
    for (const ingredients of recipes) {
      toBuyCount(ingredients, items)
      for (const one of ingredients.slice(0, 2)) matchItem(one.name, items)
    }
    expect(performance.now() - before).toBeLessThan(60)
  })
})

describe('text that a database cannot hold', () => {
  const lone = /\p{Cs}/u

  it('is never made by cutting a long line', () => {
    const [one] = splitIngredients(`${'x'.repeat(79)}🍅 and more`)
    expect(one!.name).toBe('x'.repeat(79))
    expect(lone.test(one!.name)).toBe(false)
  })

  it('is refused with a sentence', () => {
    const good = { name: 'Soup', ingredients: [{ name: 'Leeks', amount: '2' }], steps: ['Boil.'] }
    for (const over of [
      { name: 'a\ud83c' }, { ingredients: [{ name: '\udf45', amount: '' }] },
      { ingredients: [{ name: 'a', amount: '\ud83c' }] }, { steps: ['boil \ud83c'] },
    ]) expect(checkRecipe({ ...good, ...over }), JSON.stringify(over)).toHaveProperty('problem')
    expect(checkRecipe({ ...good, name: 'Soup 🍅' })).toHaveProperty('recipe')
  })
})

describe('more pasted measures', () => {
  it('parts them from the name', () => {
    for (const [line, name, amount] of [
      ['2 tablespoons (30 ml) olive oil', 'olive oil', '2 tablespoons'], ['1 cup (240 ml) milk', 'milk', '1 cup'],
      ['1 can (14 oz) tomatoes', 'tomatoes', '1 can (14 oz)'], ['1 dozen eggs', 'eggs', '1 dozen'],
      ['1 quart stock', 'stock', '1 quart'], ['2 pints milk', 'milk', '2 pints'], ['1 gallon water', 'water', '1 gallon'],
      ['1 c. flour', 'flour', '1 c.'], ['1 T sugar', 'sugar', '1 T'], ['1 t salt', 'salt', '1 t'],
      ['2 x 400g tins tomatoes', 'tomatoes', '2 x 400g tins'],
    ]) expect(parseIngredient(line!), line).toEqual({ name, amount })
    expect(parseIngredient('2 T-bone steaks')).toEqual({ name: 'T-bone steaks', amount: '2' })
  })
})

describe('size and preparation words', () => {
  const items = [item('Eggs', 0), item('Parsley', 1), item('Onion', 0), item('Beef', 0), item('Cream', 0),
    item('Butter', 0), item('Tomatoes', 0), item('Spinach', 0)]
  const found = (name: string, amount = '') => matchItem(name, items, amount)?.name

  it('do not keep an ingredient from being the household\'s item', () => {
    expect(found('large eggs')).toBe('Eggs')
    expect(found('extra-large eggs')).toBe('Eggs')
    expect(found('chopped fresh parsley')).toBe('Parsley')
    expect(found('onion, diced')).toBe('Onion')
    expect(found('onion, finely chopped')).toBe('Onion')
    expect(found('parsley (chopped)')).toBe('Parsley')
    expect(found('softened butter')).toBe('Butter')
    expect(found('baby spinach')).toBe('Spinach')
    expect(matchItem('baby spinach', [...items, item('Baby spinach', 0)])?.name).toBe('Baby spinach')
    expect(matchItem('eggs', [item('Large eggs', 0)])?.name).toBe('Large eggs')
    expect(ingredientState('large eggs', items, new Set())).toBe('At home')
  })

  it('but words that make it another thing still do', () => {
    for (const name of [
      'dried parsley', 'canned tomatoes', 'ground beef', 'sour cream', 'green onion', 'peanut butter',
      'crushed tomatoes', 'minced beef', 'onion, dried', 'extra virgin eggs',
    ]) expect(found(name), name).toBeUndefined()
    expect(found('diced tomatoes', '1 can')).toBeUndefined()
    expect(matchItem('spinach', [item('Baby spinach', 0)])).toBeUndefined()
  })

  it('are left out of the name of an item that is added', () => {
    const added = missing([
      { name: 'chopped fresh parsley', amount: '' }, { name: 'large carrots', amount: '2' },
      { name: 'carrot, grated', amount: '1' }, { name: 'baby spinach', amount: '' }, { name: 'dried basil', amount: '' },
    ], [], new Set(), [{ name: 'Carrots', sectionId: 'veg' }])
    expect(added.map((one) => [one.name, one.quantity, one.sectionId])).toEqual([
      ['Parsley', 1, null], ['Carrots', 3, 'veg'], ['baby spinach', 1, null], ['dried basil', 1, null],
    ])
  })
})

describe('amounts that add up', () => {
  it('takes the upper number of a range', () => {
    for (const amount of ['2-3', '2 – 3', '2 to 3', '1 1/2 - 3']) expect(quantityFor(amount), amount).toBe(3)
  })

  it('sums one thing before rounding up', () => {
    const twice = (a: string, b: string) =>
      missing([{ name: 'Lemon', amount: a }, { name: 'lemons', amount: b }], [], new Set(), [])[0]!.quantity
    expect(twice('1/2', '1/2')).toBe(1)
    expect(twice('1/3', '2/3')).toBe(1)
    expect(twice('1 1/2', '1 1/2')).toBe(3)
    expect(twice('1-2', '1/2')).toBe(3)
  })
})

describe('typed step numbers', () => {
  it('go, also alone on a line or with no space after', () => {
    expect(stepsFrom('Step 1\nMix.\nStep 2:\nStep 3: Bake\n1.Mix\n2.) Mix\n3)Mix\nStep 4:Rest\nSTEP 5.'))
      .toEqual(['Mix.', 'Bake', 'Mix', 'Mix', 'Mix', 'Rest'])
  })

  it('but numbers of the step stay', () => {
    const steps = ['2 eggs go in first', '350 degrees', '1.5 cups of water go in.', '3:30 minutes, then stir.']
    expect(stepsFrom(steps.join('\n'))).toEqual(steps)
  })
})
