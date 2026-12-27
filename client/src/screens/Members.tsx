import { useCallback, useEffect, useRef, useState } from 'react'
import type { Member } from '../../../shared/types.js'
import { api, ApiError } from '../api.js'
import { usePoll } from '../poll.js'
import { useSession } from '../session.js'
import { Button, Dialog, ErrorText, Heading, Shell, useAction } from '../ui.js'

const joined = (member: Member) => member.isFounder
  ? 'Started it'
  : `Joined ${new Date(member.joinedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`

export function Members() {
  const { me, setMe, refresh, signOut } = useSession()
  const account = useAction()
  const copy = useAction()
  const check = useAction()
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  const [asking, setAsking] = useState(false)
  const timer = useRef<number>(undefined)

  // If a check fails, the members already known stay on screen.
  usePoll(useCallback(() => void refresh().catch(() => {}), [refresh]))
  useEffect(() => () => clearTimeout(timer.current), [])

  const household = me!.household!
  const { members, code } = household
  const last = members.length === 1

  async function copyText(text: string, which: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      throw new Error('Could not copy. Copy the invite code by hand.')
    }
    setCopied(which)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 2000)
  }

  const share = () => copy.run(async () => {
    const url = `${location.origin}/join/${code}`
    if (!navigator.share) return copyText(url, 'link')
    try {
      await navigator.share({ title: `Join ${household.name}`, url })
    } catch (err) {
      // Closing the share sheet is not a failure.
      if ((err as Error).name !== 'AbortError') await copyText(url, 'link')
    }
  })

  // Asks for the latest members, so the warning about deleting the household is right. The
  // button that opened the dialog stays enabled, so the focus can return to it.
  function askToLeave() {
    setAsking(true)
    check.run(refresh)
  }

  const leave = () => account.run(async () => {
    try {
      await api('POST', '/household/leave')
      setMe({ user: me!.user, household: null })
    } catch (err) {
      // Already out, from somewhere else: this screen is out of date.
      if (!(err instanceof ApiError && err.code === 'no_household')) throw err
      await refresh()
    } finally {
      setAsking(false)
    }
  })

  return (
    <Shell active="members">
      <Heading>{household.name}</Heading>
      <p className="count">{members.length} {last ? 'member' : 'members'}</p>
      <ul className="members">
        {members.map((member) => (
          <li key={member.id}>
            <div className="initial" aria-hidden="true">{Array.from(member.name)[0]?.toUpperCase()}</div>
            <div>
              <div className="member-name">{member.name}</div>
              <div className="member-note">{joined(member)}</div>
            </div>
          </li>
        ))}
      </ul>
      <section className="invite" aria-labelledby="invite-label">
        <h2 id="invite-label">Invite code</h2>
        <div className="invite-code" data-testid="invite-code">{code.slice(0, 3)} {code.slice(3)}</div>
        <div className="invite-actions">
          <Button variant="light" disabled={copy.busy} onClick={share}>
            {copied === 'link' ? 'Copied' : 'Share link'}
          </Button>
          <Button variant="outline" disabled={copy.busy} onClick={() => copy.run(() => copyText(code, 'code'))}>
            {copied === 'code' ? 'Copied' : 'Copy code'}
          </Button>
        </div>
        <span className="visually-hidden" role="status">{copied ? 'Copied' : ''}</span>
      </section>
      <ErrorText>{copy.error || account.error}</ErrorText>
      <div className="account">
        <button type="button" className="quiet" disabled={account.busy} onClick={() => account.run(signOut)}>Sign out</button>
        <button type="button" className="quiet" disabled={account.busy} onClick={askToLeave}>Leave household</button>
      </div>
      {asking && (
        <Dialog title="Leave household" busy={account.busy} onClose={() => setAsking(false)}>
          <p>
            {last
              ? "You're the last member. Leaving deletes this household and its items."
              : `Leave ${household.name}? You can join again with the invite code.`}
          </p>
          <ErrorText>{check.error}</ErrorText>
          <div className="dialog-actions">
            <Button disabled={account.busy || check.busy || check.error !== ''} onClick={leave}>Leave household</Button>
            <Button variant="outline" data-safe disabled={account.busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </Shell>
  )
}
