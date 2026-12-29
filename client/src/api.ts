export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message)
  }
}

const TIMEOUT_MS = 10_000
const UPLOAD_TIMEOUT_MS = 60_000

let signedOut = () => {}

/** Called whenever the server answers that there is no session. */
export function onSignedOut(listener: () => void) {
  signedOut = listener
}

function parseJson(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * A request to the API with the session cookie. `path` comes without `/api`. With `cache`, which
 * keeps the tag of the answer, the answer is undefined while the server has nothing else to say.
 */
export async function api<T>(method: string, path: string, body?: unknown | Blob, cache?: { etag?: string }): Promise<T> {
  const init: RequestInit = {
    method,
    signal: AbortSignal.timeout(body instanceof Blob ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS),
  }
  if (body instanceof Blob) {
    init.headers = { 'content-type': body.type }
    init.body = body
  } else if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  if (cache?.etag) init.headers = { ...init.headers, 'if-none-match': cache.etag }

  let res: Response
  let text: string
  try {
    res = await fetch(`/api${path}`, init)
    // Read here, because the connection can also be lost or time out halfway through an answer.
    text = await res.text()
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 'network', 0)
  }
  if (res.status === 204 || (res.status === 304 && cache)) return undefined as T

  const data = parseJson(text)
  if (res.ok && data !== null) {
    if (cache) cache.etag = res.headers.get('etag') ?? undefined
    return data as T
  }
  if (res.status === 401) signedOut()
  throw new ApiError(
    data?.error?.message ?? 'Something went wrong. Please try again.',
    data?.error?.code ?? 'server_error',
    res.status,
  )
}
