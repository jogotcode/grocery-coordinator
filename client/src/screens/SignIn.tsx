import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Me } from '../../../shared/types.js'
import { api } from '../api.js'
import { useSession } from '../session.js'
import { Button, buttonClass, ErrorText, Field, Heading, useAction } from '../ui.js'
import { Avocados } from './Avocados.js'

export function SignIn() {
  const { setMe } = useSession()
  const { busy, error, run } = useAction()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    run(async () => setMe(await api<Me>('POST', '/auth/signin', { email, password })))
  }

  return (
    <main className="screen">
      <form noValidate onSubmit={submit}>
        <Avocados />
        <Heading>Welcome back</Heading>
        <div className="fields fields-spaced">
          <Field label="Email" placeholder="you@example.com" type="email" autoComplete="email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label="Password" type="password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="actions">
          <Button type="submit" disabled={busy}>Sign in</Button>
          <Link className={buttonClass('outline')} to="/signup">Create an account</Link>
        </div>
      </form>
    </main>
  )
}
