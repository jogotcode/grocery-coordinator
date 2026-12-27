import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Me } from '../../shared/types.js'
import { api, ApiError, onSignedOut } from './api.js'
import { Button, ErrorText } from './ui.js'

interface Session {
  me: Me | null
  loading: boolean
  setMe(me: Me | null): void
  refresh(): Promise<void>
  signOut(): Promise<void>
}

const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession needs a SessionProvider')
  return session
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setState] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState('')
  // Counts changes, so a slow refresh cannot bring back what has since changed.
  const version = useRef(0)
  // Refreshes can overlap; an answer older than one already shown is dropped.
  const asks = useRef(0)
  const shown = useRef(0)

  const setMe = useCallback((next: Me | null) => {
    version.current++
    // Only these two: sign-up and sign-in also answer with a token, which the web app must not keep.
    setState(next && { user: next.user, household: next.household })
  }, [])

  const refresh = useCallback(async () => {
    const asked = version.current
    const order = ++asks.current
    try {
      const next = await api<Me>('GET', '/me')
      if (asked !== version.current || order < shown.current) return
      shown.current = order
      setState({ user: next.user, household: next.household })
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) throw err
    }
  }, [])

  const signOut = useCallback(async () => {
    await api('POST', '/auth/signout')
    setMe(null)
  }, [setMe])

  const load = useCallback(() => {
    setLoading(true)
    setFailure('')
    refresh()
      .catch((err: Error) => setFailure(err.message))
      .finally(() => setLoading(false))
  }, [refresh])

  useEffect(() => {
    onSignedOut(() => setMe(null))
    load()
  }, [load, setMe])

  if (failure) {
    return (
      <main className="screen">
        <ErrorText>{failure}</ErrorText>
        <Button onClick={load}>Try again</Button>
      </main>
    )
  }
  return <SessionContext value={{ me, loading, setMe, refresh, signOut }}>{children}</SessionContext>
}
