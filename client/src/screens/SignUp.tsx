import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Me } from '../../../shared/types.js'
import { api } from '../api.js'
import { useSession } from '../session.js'
import { Button, buttonClass, ErrorText, Field, Heading, useAction } from '../ui.js'
import { Avocados } from './Avocados.js'

export function SignUp() {
  const { setMe } = useSession()
  const { busy, error, run } = useAction()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    run(async () => setMe(await api<Me>('POST', '/auth/signup', { name, email, password })))
  }

  return (
    <main className="screen">
      <form noValidate onSubmit={submit}>
        <Avocados />
        <Heading>Create your account</Heading>
        <p className="lead">Then start a household, or join one.</p>
        <div className="fields">
          <Field label="Name" placeholder="Your name" autoComplete="name" maxLength={60}
            value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Email" placeholder="you@example.com" type="email" autoComplete="email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label="Password" placeholder="At least 8 characters" type="password" autoComplete="new-password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="actions">
          <Button type="submit" disabled={busy}>Create account</Button>
          <Link className={buttonClass('outline')} to="/signin">I already have an account</Link>
        </div>
      </form>
    </main>
  )
}
