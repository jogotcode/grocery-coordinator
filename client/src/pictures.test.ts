import { describe, expect, test } from 'vitest'
import { drawingFor } from './pictures.js'

describe('drawingFor', () => {
  test.each([
    ['Bananas', 'bananas'], ['banana', 'bananas'], ['AVOCADO', 'avocados'], ['Lemons', 'lemons'],
    ['Surface cleaner', 'cleaner'], ['Trash bags', 'trash bags'], ['trash bag', 'trash bags'],
    ['Paper towels', 'paper towels'], ['Whole milk', 'milk'], ['Eggs', 'eggs'], ['Egg', 'eggs'],
    ['Salted butter', 'butter'], ['Lemon cleaner', 'cleaner'],
  ])('%s is drawn as %s', (name, drawing) => {
    expect(drawingFor(name)).toBe(drawing)
  })

  test.each(['Buttermilk', 'Eggplant', 'Peanut butter', 'Bags', 'Towels', 'Rice', '', 'constructor'])(
    '"%s" has no drawing', (name) => {
      expect(drawingFor(name)).toBeNull()
    })
})
