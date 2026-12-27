import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import type { Me } from '../../../shared/types.js'
import { api } from '../api.js'
import { useSession } from '../session.js'
import { Button, buttonClass, ErrorText, Heading, useAction } from '../ui.js'
import { Avocados } from './Avocados.js'

const PENDING = 'pendingInvite'

/** Where to go after signing up or in, if an invite link led there. */
export function pendingInvitePath(): string | null {
  const code = sessionStorage.getItem(PENDING)
  return code && `/join/${encodeURIComponent(code)}`
}

export function Join() {
  const { code = '' } = useParams()
  return <Invite key={code} code={code} />
}

function Invite({ code }: { code: string }) {
  const { me, setMe } = useSession()
  const join = useAction()
  const [household, setHousehold] = useState('')
  const [failure, setFailure] = useState('')
  const signedIn = me !== null

  useEffect(() => {
    api<{ householdName: string }>('GET', `/invites/${encodeURIComponent(code)}`)
      .then((invite) => setHousehold(invite.householdName))
      .catch((err: Error) => setFailure(err.message))
  }, [code])

  // Kept only while signed out, to come back here after sign-up or sign-in.
  useEffect(() => {
    if (signedIn) sessionStorage.removeItem(PENDING)
    else if (household) sessionStorage.setItem(PENDING, code)
  }, [signedIn, household, code])

  if (me?.household?.code === code.toUpperCase().replace(/[^A-Z0-9]/g, '')) return <Navigate to="/" replace />

  if (failure) {
    return (
      <main className="screen">
        <div className="actions">
          <ErrorText>{failure}</ErrorText>
          <Link className={buttonClass('primary')} to="/">Continue</Link>
        </div>
      </main>
    )
  }
  if (!household) return null

  return (
    <main className="screen">
      <Avocados />
      <Heading>Join {household}</Heading>
      <p className="lead">Everyone in a household shares one list.</p>
      <ErrorText>{join.error}</ErrorText>
      <div className="actions">
        {me ? (
          <>
            <Button disabled={join.busy}
              onClick={() => join.run(async () => setMe(await api<Me>('POST', '/household/join', { code })))}>
              Join household
            </Button>
            <Link className={buttonClass('outline')} to="/">Not now</Link>
          </>
        ) : (
          <>
            <Link className={buttonClass('primary')} to="/signup">Create account</Link>
            <Link className={buttonClass('outline')} to="/signin">I already have an account</Link>
          </>
        )}
      </div>
    </main>
  )
}
