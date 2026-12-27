const PENDING = 'pendingInvite'

/** An invite neither accepted nor declined yet: where to go back to it. */
export function pendingInvitePath(): string | null {
  const code = sessionStorage.getItem(PENDING)
  return code && `/join/${encodeURIComponent(code)}`
}

export const keepInvite = (code: string) => sessionStorage.setItem(PENDING, code)

export const forgetInvite = () => sessionStorage.removeItem(PENDING)
