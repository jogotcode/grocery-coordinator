import { useState, type FormEvent } from 'react'
import type { Me } from '../../../shared/types.js'
import { api } from '../api.js'
import { useSession } from '../session.js'
import { Button, ErrorText, Field, Heading, IconButton, useAction } from '../ui.js'

export function StartOrJoin() {
  const { setMe } = useSession()
  const start = useAction()
  const join = useAction()
  const leave = useAction()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const busy = start.busy || join.busy || leave.busy

  function create(event: FormEvent) {
    event.preventDefault()
    start.run(async () => setMe(await api<Me>('POST', '/household', { name })))
  }

  function joinByCode(event: FormEvent) {
    event.preventDefault()
    join.run(async () => setMe(await api<Me>('POST', '/household/join', { code })))
  }

  // The only screen before this one is the account screen, so going back signs out.
  function back() {
    leave.run(async () => {
      await api('POST', '/auth/signout')
      setMe(null)
    })
  }

  return (
    <main className="screen">
      <IconButton className="back" label="Back" icon="back" disabled={busy} onClick={back} />
      <Heading>Your household</Heading>
      <p className="lead lead-wide">Everyone in a household shares one list.</p>
      <ErrorText>{leave.error}</ErrorText>
      <form className="card card-tile" noValidate onSubmit={create}>
        <h2>Start a new one</h2>
        <Field label="Household name" placeholder="Our home" maxLength={60}
          value={name} onChange={(e) => setName(e.target.value)} />
        <ErrorText>{start.error}</ErrorText>
        <Button type="submit" disabled={busy}>Create household</Button>
      </form>
      <form className="card card-lined" noValidate onSubmit={joinByCode}>
        <h2>Join with a code</h2>
        <Field label="Invite code" placeholder="6 letters or numbers" autoComplete="off" autoCapitalize="characters"
          value={code} onChange={(e) => setCode(e.target.value)} />
        <ErrorText>{join.error}</ErrorText>
        <Button type="submit" variant="outline" disabled={busy}>Join household</Button>
      </form>
    </main>
  )
}
