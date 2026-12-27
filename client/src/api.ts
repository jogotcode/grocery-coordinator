export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message)
  }
}

let signedOut = () => {}

/** Called whenever the server answers that there is no session. */
export function onSignedOut(listener: () => void) {
  signedOut = listener
}

/** A request to the API with the session cookie. `path` comes without `/api`. */
export async function api<T>(method: string, path: string, body?: unknown | Blob): Promise<T> {
  const init: RequestInit = { method }
  if (body instanceof Blob) {
    init.headers = { 'content-type': body.type }
    init.body = body
  } else if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 'network', 0)
  }
  if (res.status === 204) return undefined as T

  const data = await res.json().catch(() => null)
  if (res.ok && data !== null) return data as T
  if (res.status === 401) signedOut()
  throw new ApiError(
    data?.error?.message ?? 'Something went wrong. Please try again.',
    data?.error?.code ?? 'server_error',
    res.status,
  )
}
