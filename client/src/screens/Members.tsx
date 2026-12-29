import { useCallback } from 'react'
import type { Member } from '../../../shared/types.js'
import { HouseholdActions } from '../components/HouseholdActions.js'
import { usePoll } from '../poll.js'
import { useSession } from '../session.js'
import { Heading, Shell } from '../ui.js'

const joined = (member: Member) => member.isFounder
  ? 'Started it'
  : `Joined ${new Date(member.joinedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`

export function Members() {
  const { me, refresh } = useSession()

  // If a check fails, the members already known stay on screen.
  usePoll(useCallback(() => void refresh().catch(() => {}), [refresh]))

  const household = me!.household!
  const { members } = household
  const last = members.length === 1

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
      <HouseholdActions />
    </Shell>
  )
}
