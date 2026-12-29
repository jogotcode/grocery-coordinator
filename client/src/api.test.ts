import { afterEach, expect, test, vi } from 'vitest'
import { api } from './api.js'

const unreachable = { code: 'network', message: 'Could not reach the server. Check your connection and try again.' }

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

/** A server that never answers; the request ends only when it is given up. */
const silent = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
})

test.each([
  ['a request', undefined, 10_000],
  ['a photo', new Blob(['x'], { type: 'image/png' }), 60_000],
])('%s without an answer is given up', async (_what, body, expected) => {
  const given = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(given.signal)
  vi.stubGlobal('fetch', silent)
  const asked = api('PUT', '/x', body)
  expect(timeout).toHaveBeenCalledWith(expected)
  given.abort(new DOMException('too long', 'TimeoutError'))
  await expect(asked).rejects.toMatchObject(unreachable)
})

test('an answer that breaks off is a connection failure too', async () => {
  const body = new ReadableStream({ start(stream) { stream.error(new Error('cut off')) } })
  vi.stubGlobal('fetch', async () => new Response(body))
  await expect(api('GET', '/x')).rejects.toMatchObject(unreachable)
})

test('answers without a body, and errors that are not JSON', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
  await expect(api('DELETE', '/x')).resolves.toBeUndefined()
  vi.stubGlobal('fetch', async () => new Response('<p>Bad gateway</p>', { status: 502 }))
  await expect(api('GET', '/x')).rejects.toMatchObject({ code: 'server_error', status: 502 })
})

test('a check can say what it has, and hears when there is nothing new', async () => {
  const sent: (string | null)[] = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(new Headers(init.headers).get('if-none-match'))
    return sent.length === 1
      ? new Response('{"a":1}', { headers: { etag: '"x"' } })
      : new Response(null, { status: 304 })
  })
  const cache: { etag?: string } = {}
  await expect(api('GET', '/x', undefined, cache)).resolves.toEqual({ a: 1 })
  await expect(api('GET', '/x', undefined, cache)).resolves.toBeUndefined()
  expect(sent).toEqual([null, '"x"'])
})
