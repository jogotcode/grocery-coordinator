import { Button, ErrorText } from '../ui.js'

/** In the place of a screen's buttons while it is not known whether what it sent was saved. */
export function Unconfirmed({ sending, failures, giveUp = 'Go back to editing', onRetry, onGiveUp }: {
  sending: boolean
  /** How often the server has failed on it: after twice, trying again may never help. */
  failures: number
  giveUp?: string
  onRetry(): void
  onGiveUp(): void
}) {
  return (
    <>
      <ErrorText>We couldn’t confirm that this was saved. Check your connection, then try again.</ErrorText>
      <Button disabled={sending} onClick={onRetry}>Try again</Button>
      {failures >= 2 && (
        <>
          <p className="give-up">It may already have been saved. Check before you send it again.</p>
          <Button variant="outline" disabled={sending} onClick={() => {
            onGiveUp()
            // This button goes with the rest.
            document.querySelector('h1')?.focus()
          }}>
            {giveUp}
          </Button>
        </>
      )}
    </>
  )
}
