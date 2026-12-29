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

  it('keeps one request id until what is sent changes or has been sent', () => {
    const queue = queueFor('c')
    queue.put(entry('Rice'))
    const id = queue.requestId(queue.entries())
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(queue.requestId([...queue.entries()])).toBe(id)
    expect(queue.requestId([entry('Rice', 2)])).not.toBe(id)
    const next = queue.requestId(queue.entries())
    queue.sent(queue.entries())
    expect(queue.entries()).toEqual([])
    queue.put(entry('Rice'))
    expect(queue.requestId(queue.entries())).not.toBe(next)
  })

  it('leaves what was changed after sending', () => {
    const queue = queueFor('d')
    queue.put(entry('Rice'))
    queue.put(entry('Milk'))
    const sending = queue.entries()
    queue.put(entry('Milk'))
    queue.sent(sending)
    expect(names(queue.entries())).toEqual([['Milk', 2]])
  })

  it('is kept for one owner only, and is gone when another comes', () => {
    queueFor('e').put(entry('Rice'))
    expect(queueFor('e').entries()).toHaveLength(1)
    queueFor(null)
    expect(queueFor('e').entries()).toEqual([])
  })
})
