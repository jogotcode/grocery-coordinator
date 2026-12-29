import { expect, test as base } from '@playwright/test'

/** Every test also fails on a console error, a request to an API, or one that leaves the site. */
export const test = base.extend<{ watched: void }>({
  watched: [async ({ context, baseURL }, use) => {
    const errors: string[] = []
    const strays: string[] = []
    const origin = new URL(baseURL!).origin
    context.on('console', (message) => {
      // The text reader says this of every picture, on the error stream.
      if (message.type() === 'error' && !/^Estimating resolution as \d+$/.test(message.text())) errors.push(message.text())
    })
    context.on('weberror', (error) => errors.push(error.error().message))
    context.on('request', (request) => {
      const url = new URL(request.url())
      if (url.protocol === 'data:' || url.protocol === 'blob:') return
      if (url.origin !== origin || /(^|\/)api(\/|$)/.test(url.pathname)) strays.push(request.url())
    })
    await use()
    expect(errors).toEqual([])
    expect(strays).toEqual([])
  }, { auto: true }],
})
