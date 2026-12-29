import { Button, ErrorText } from '../ui.js'

/** In the place of a screen's buttons while it is not known whether what it sent was saved. */
export function Unconfirmed({ sending, onRetry }: { sending: boolean; onRetry(): void }) {
  return (
    <>
      <ErrorText>We couldn’t confirm that this was saved. Check your connection, then try again.</ErrorText>
      <Button disabled={sending} onClick={onRetry}>Try again</Button>
    </>
  )
}
