import { describe, expect, it } from 'vitest'
import { queueFor, type Queued } from './queue.js'

const entry = (name: string, quantity = 1, more: Partial<Queued> = {}): Queued =>
  ({ key: name.toLowerCase(), name, quantity, section: null, photo: null, ...more })
const names = (entries: Queued[]) => entries.map((one) => [one.name, one.quantity])

describe('the to-be-added group', () => {
  it('adds the quantities of two with a name, up to 999', () => {
    const queue = queueFor('a')
    const photo = new Blob(['x'])
    queue.put(entry('Rice', 2, { photo }))
    queue.put(entry('Milk'))
    queue.put(entry('rice', 3, { section: 's1' }))
    expect(names(queue.entries())).toEqual([['Rice', 5], ['Milk', 1]])
    expect(queue.entries()[0]).toMatchObject({ section: 's1', photo })
    queue.put(entry('milk', 999))
    expect(queue.entries()[1]!.quantity).toBe(999)
  })

  it('takes an entry out at minus from 1', () => {
    const queue = queueFor('b')
    queue.put(entry('Rice', 2))
    queue.adjust('rice', -1)
    expect(names(queue.entries())).toEqual([['Rice', 1]])
    queue.adjust('rice', -1)
    expect(queue.entries()).toEqual([])
  })

  const items = (entries: Queued[]) =>
    entries.map(({ name, quantity }) => ({ name, quantity, sectionId: null }))

  it('keeps a request, with its id, until it is known what became of it', () => {
    const queue = queueFor('c')
    queue.put(entry('Rice'))
    expect(queue.unanswered()).toBeNull()
    const sent = queue.send(queue.entries(), items(queue.entries()))
    expect(sent.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    queue.put(entry('Rice', 2))
    expect(queue.unanswered()).toBe(sent)
    expect(sent.items).toEqual([{ name: 'Rice', quantity: 1, sectionId: null }])

    // Refused: nothing was added, and the group is as it was.
    queue.answered(false)
    expect(queue.unanswered()).toBeNull()
    expect(names(queue.entries())).toEqual([['Rice', 3]])
    expect(queue.send(queue.entries(), items(queue.entries())).id).not.toBe(sent.id)
  })

  it('takes out what was added, and keeps what was raised or queued since', () => {
    const queue = queueFor('d')
    const photo = new Blob(['x'])
    queue.put(entry('Rice', 2, { photo }))
    queue.put(entry('Milk'))
    queue.put(entry('Eggs', 4))
    queue.send(queue.entries(), items(queue.entries()))
    queue.put(entry('Rice', 3))
    queue.adjust('eggs', -1)
    queue.put(entry('Beans'))
    queue.answered(true)
    expect(names(queue.entries())).toEqual([['Rice', 3], ['Beans', 1]])
    // Its photo went with what was sent.
    expect(queue.entries()[0]!.photo).toBeNull()
    expect(queue.unanswered()).toBeNull()
  })

  it('is kept for one owner only, and is gone when another comes', () => {
    queueFor('e').put(entry('Rice'))
    expect(queueFor('e').entries()).toHaveLength(1)
    queueFor(null)
    expect(queueFor('e').entries()).toEqual([])
  })
})
