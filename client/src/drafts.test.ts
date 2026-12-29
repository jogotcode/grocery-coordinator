import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { BLANK, contentOf, draftOf, draftsFor, type Draft } from './drafts.js'
import { forgetKept } from './kept.js'
import { memoryStorage } from './test/storage.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const soup: Recipe = {
  id: 'r1', name: 'Soup', photoUrl: null, ingredients: [{ name: 'Leeks', amount: '2' }], steps: ['Boil.'], version: 3,
}
const typed: Draft = { ...BLANK, name: ' Stew ', item: 'Beans', amount: '1 can', text: '1. Simmer.' }
const lost = () => new ApiError('Could not reach the server.', 'network', 0)
const calls = () => vi.mocked(api).mock.calls.map(([method, path, body]) =>
  [method, path, body instanceof Blob ? 'blob' : body] as const)
const fields = (draft: Draft) => [draft.name, draft.text, draft.base]

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.mocked(api).mockReset()
})
afterEach(() => {
  draftsFor(null)
  vi.unstubAllGlobals()
})

describe('a recipe being typed', () => {
  it('is what it would save, with the ingredient not yet put in the grid', () => {
    expect(contentOf(typed))
      .toEqual({ name: 'Stew', ingredients: [{ name: 'Beans', amount: '1 can' }], steps: ['Simmer.'] })
    expect(contentOf(draftOf(soup))).toEqual({ name: 'Soup', ingredients: soup.ingredients, steps: soup.steps })
  })

  it('is kept across a reload, without the photo, and only for its owner', () => {
    draftsFor('a').change('new', { ...typed, photo: new Blob(['x']) }, null)
    expect(draftsFor('a').snapshot().new!.draft.photo).not.toBeNull()
    expect(draftsFor('b').snapshot()).toEqual({})
    expect(draftsFor('a').snapshot().new!.draft).toMatchObject({ name: ' Stew ', photo: null, hadPhoto: true })
    draftsFor(null)
    forgetKept()
    expect(draftsFor('a').snapshot()).toEqual({})
  })

  it('that says nothing new is forgotten', () => {
    const drafts = draftsFor('c')
    drafts.change('r1', { ...draftOf(soup), name: 'Leek soup' }, soup)
    expect(drafts.snapshot().r1).toBeDefined()
    drafts.change('r1', draftOf(soup), soup)
    expect(drafts.snapshot()).toEqual({})
    drafts.change('new', { ...BLANK, name: 'a' }, null)
    drafts.change('new', BLANK, null)
    expect(drafts.snapshot()).toEqual({})
  })

  it('is checked before anything is sent', async () => {
    const drafts = draftsFor('d')
    drafts.change('new', { ...BLANK, name: 'Stew' }, null)
    await drafts.save('new', null)
    expect(drafts.snapshot().new!.error).toBe('A recipe needs 1 to 50 ingredients.')
    expect(calls()).toEqual([])
  })
})

describe('saving a new recipe', () => {
  it('sends it and then its photo, and forgets the draft', async () => {
    vi.mocked(api).mockResolvedValue({ ...soup, photoUrl: null })
    const drafts = draftsFor('e')
    drafts.subscribe(() => {})
    drafts.change('new', { ...typed, photo: new Blob(['x']) }, null)
    await drafts.save('new', null)
    expect(calls().map(([method, path]) => [method, path])).toEqual([['POST', '/recipes'], ['PUT', '/recipes/r1/photo']])
    expect(drafts.taken('new')).toMatchObject({ recipe: { id: 'r1' }, notice: null })
    expect(drafts.taken('new')).toBeNull()
    expect(drafts.snapshot()).toEqual({})
  })

  it('stays locked while it is not known to be saved, and is sent again as it was', async () => {
    vi.mocked(api).mockRejectedValue(lost())
    await (draftsFor('f').change('new', typed, null), draftsFor('f').save('new', null))
    draftsFor(null)
    const drafts = draftsFor('f')
    expect(drafts.snapshot().new).toMatchObject({ lost: true })
    drafts.change('new', { ...typed, name: 'Other' }, null)
    drafts.discard('new')
    expect(drafts.snapshot().new!.draft.name).toBe(' Stew ')
    vi.mocked(api).mockResolvedValue(soup)
    drafts.subscribe(() => {})
    await drafts.save('new', null)
    const [first, second] = calls()
    expect(second![2]).toEqual(first![2])
    expect(drafts.snapshot()).toEqual({})
  })

  it('says so when the photo did not go', async () => {
    vi.mocked(api).mockResolvedValueOnce(soup).mockRejectedValueOnce(new ApiError('That file is too large.', 'too_large', 413))
    const drafts = draftsFor('g')
    drafts.change('new', { ...typed, photo: new Blob(['x']) }, null)
    await drafts.save('new', null)
    expect(drafts.taken('new')!.notice).toBe('The recipe was saved, but not its photo. That file is too large.')
  })
})

describe('saving a change', () => {
  const change = { ...draftOf(soup), name: 'Leek soup' }

  it('sends the version it was read at, also when theirs is newer by then', async () => {
    vi.mocked(api).mockRejectedValue(new ApiError('Someone else changed this recipe.', 'changed', 409))
    const drafts = draftsFor('h')
    drafts.change('r1', change, soup)
    const theirs = { ...soup, name: 'Theirs', version: 4 }
    await drafts.save('r1', theirs)
    expect(calls()[0]![2]).toMatchObject({ version: 3, name: 'Leek soup' })
    expect(drafts.snapshot().r1).toMatchObject({ conflict: true })
    expect(fields(drafts.snapshot().r1!.draft)).toEqual(['Leek soup', 'Boil.', 3])
    // "Save over theirs".
    vi.mocked(api).mockResolvedValue({ ...soup, name: 'Leek soup', version: 5 })
    await drafts.save('r1', theirs, true)
    expect(calls()[1]![2]).toMatchObject({ version: 4, name: 'Leek soup' })
    expect(drafts.snapshot()).toEqual({})
  })

  it('sends only the photo when nothing else was changed', async () => {
    vi.mocked(api).mockResolvedValue(soup)
    const drafts = draftsFor('i')
    drafts.change('r1', { ...draftOf(soup), photo: new Blob(['x']) }, soup)
    await drafts.save('r1', { ...soup, name: 'Theirs', version: 4 })
    expect(calls().map(([method, path]) => [method, path])).toEqual([['PUT', '/recipes/r1/photo']])
  })

  it('of a recipe removed meanwhile makes it anew, when asked to', async () => {
    vi.mocked(api).mockResolvedValue({ ...soup, id: 'r2' })
    const drafts = draftsFor('j')
    drafts.change('r1', change, soup)
    drafts.subscribe(() => {})
    await drafts.save('r1', null)
    expect(calls()[0]!.slice(0, 2)).toEqual(['POST', '/recipes'])
    expect(drafts.taken('r1')!.recipe.id).toBe('r2')
    expect(drafts.snapshot()).toEqual({})
  })

  it('keeps what was typed when it cannot be saved', async () => {
    vi.mocked(api).mockRejectedValue(lost())
    const drafts = draftsFor('k')
    drafts.change('r1', change, soup)
    await drafts.save('r1', soup)
    expect(drafts.snapshot().r1).toMatchObject({ error: 'Could not reach the server.', lost: false, sending: false })
    drafts.discard('r1')
    expect(drafts.snapshot()).toEqual({})
  })
})
