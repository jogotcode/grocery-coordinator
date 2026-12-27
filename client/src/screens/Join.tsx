import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { cleanInviteCode } from '../../../shared/inviteCode.js'
import type { Me } from '../../../shared/types.js'
import { api, ApiError } from '../api.js'
import { useSession } from '../session.js'
import { Button, buttonClass, ErrorText, Heading, useAction } from '../ui.js'
import { Avocados } from './Avocados.js'

const PENDING = 'pendingInvite'

/** An invite neither accepted nor declined yet: where to go back to it. */
export function pendingInvitePath(): string | null {
  const code = sessionStorage.getItem(PENDING)
  return code && `/join/${encodeURIComponent(code)}`
}

const forgetInvite = () => sessionStorage.removeItem(PENDING)

export function Join() {
  const { code = '' } = useParams()
  return <Invite key={code} code={code} />
}

function Invite({ code }: { code: string }) {
  const { me, setMe } = useSession()
  const join = useAction()
  const [household, setHousehold] = useState('')
  const [failure, setFailure] = useState<Error | null>(null)
  const [attempt, setAttempt] = useState(0)
  const current = me?.household
  const already = current?.code === cleanInviteCode(code)
  // No household has this code, so there is nothing to come back to.
  const bad = failure instanceof ApiError && failure.code === 'bad_code'

  useEffect(() => {
    api<{ householdName: string }>('GET', `/invites/${encodeURIComponent(code)}`)
      .then((invite) => setHousehold(invite.householdName))
      .catch(setFailure)
  }, [code, attempt])

  // Kept until the person joins or declines: through sign-up, a failed lookup, or leaving.
  useEffect(() => {
    if (already || bad) forgetInvite()
    else sessionStorage.setItem(PENDING, code)
  }, [already, bad, code])

  if (already) return <Navigate to="/" replace />

  function tryAgain() {
    setFailure(null)
    setAttempt((n) => n + 1)
  }

  const accept = () => join.run(async () => {
    try {
      setMe(await api<Me>('POST', '/household/join', { code }))
    } catch (err) {
      if (err instanceof ApiError && err.code === 'bad_code') setFailure(err)
      throw err
    }
  })

  if (failure) {
    return (
      <main className="screen">
        <div className="actions">
          <ErrorText>{failure.message}</ErrorText>
          {bad ? (
            <Link className={buttonClass('primary')} to="/">Continue</Link>
          ) : (
            <>
              <Button onClick={tryAgain}>Try again</Button>
              <Link className={buttonClass('outline')} to="/" onClick={forgetInvite}>Not now</Link>
            </>
          )}
        </div>
      </main>
    )
  }
  if (!household) return null

  return (
    <main className="screen">
      <Avocados />
      <Heading>Join {household}</Heading>
      <p className="lead">
        {current
          ? `You're in ${current.name} now. Leave it first, then open this link again.`
          : 'Everyone in a household shares one list.'}
      </p>
      <ErrorText>{join.error}</ErrorText>
      <div className="actions">
        {current ? (
          <>
            <Link className={buttonClass('primary')} to="/members">Go to Members</Link>
            <Link className="quiet quiet-link" to="/" onClick={forgetInvite}>Stay in {current.name}</Link>
          </>
        ) : me ? (
          <>
            <Button disabled={join.busy} onClick={accept}>Join household</Button>
            <Link className={buttonClass('outline')} to="/" onClick={forgetInvite}>Not now</Link>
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
