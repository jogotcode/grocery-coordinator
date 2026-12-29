import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Me } from '../../shared/types.js'
import { api, ApiError, onSignedOut } from './api.js'
import { forgetInvite } from './invite.js'
import { addingFor } from './adding.js'
import { draftsFor } from './drafts.js'
import { forgetKept } from './kept.js'
import { listFor } from './list.js'
import { queueFor, queueOwner } from './queue.js'
import { recipesFor } from './recipes.js'
import { scanFor } from './scan.js'
import { Button, ErrorText } from './ui.js'

const SIGNED_IN = 'signedIn'

/** Whether someone was signed in here and did not choose to sign out. */
export const sessionWasLost = () => localStorage.getItem(SIGNED_IN) !== null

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

  const show = useCallback((next: Me) => {
    localStorage.setItem(SIGNED_IN, 'yes')
    // Only these two: sign-up and sign-in also answer with a token, which the web app must not keep.
    setState({ user: next.user, household: next.household })
  }, [])

  const setMe = useCallback((next: Me | null) => {
    version.current++
    if (next) show(next)
    else setState(null)
  }, [show])

  const refresh = useCallback(async () => {
    const asked = version.current
    const order = ++asks.current
    try {
      const next = await api<Me>('GET', '/me')
      if (asked !== version.current || order < shown.current) return
      shown.current = order
      show(next)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) throw err
    }
  }, [show])

  const signOut = useCallback(async () => {
    await api('POST', '/auth/signout')
    localStorage.removeItem(SIGNED_IN)
    // The next person to sign in here was not the one invited.
    forgetInvite()
    forgetKept()
    setMe(null)
  }, [setMe])

  // Signing out, or leaving the household, empties the "To be added" group and the shop being scanned.
  // A session that only ran out keeps them for its owner: what was sent may have been saved.
  const owner = me?.household ? queueOwner(me.user.id, me.household.id) : null
  const left = me !== null && !me.household
  useEffect(() => {
    if (left) forgetKept()
    queueFor(owner)
    scanFor(owner)
    addingFor(owner)
    draftsFor(owner)
    // The store of a new owner is made by the screen that shows it.
    if (!owner) {
      listFor(null, () => {})
      recipesFor(null, () => {})
    }
  }, [owner, left])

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
