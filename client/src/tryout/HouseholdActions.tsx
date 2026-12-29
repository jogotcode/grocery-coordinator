/** Stands in for `../components/HouseholdActions.tsx` in the try-out build. */
import './tryout.css'
import { useState } from 'react'
import { api } from '../api.js'
import { forgetKept } from '../kept.js'
import { Button, Dialog, ErrorText, useAction } from '../ui.js'

export function HouseholdActions() {
  const reset = useAction()
  const [asking, setAsking] = useState(false)

  const startOver = () => reset.run(async () => {
    await api('POST', '/tryout/reset')
    forgetKept()
    // A fresh load at the items, so nothing of the old list is left on screen.
    location.replace(location.pathname + location.search)
  })

  return (
    <>
      <section className="invite" aria-labelledby="tryout-label">
        <h2 id="tryout-label">Try-out version</h2>
        <p className="invite-text">Your list is saved on this phone only. Inviting people comes with the full app.</p>
      </section>
      <div className="account account-single">
        <button type="button" className="quiet" onClick={() => setAsking(true)}>Start over</button>
      </div>
      {asking && (
        <Dialog title="Start over" busy={reset.busy} onClose={() => setAsking(false)}>
          <p>Start over with the sample list? Your changes on this phone are deleted.</p>
          <ErrorText>{reset.error}</ErrorText>
          <div className="dialog-actions">
            <Button disabled={reset.busy} onClick={startOver}>Start over</Button>
            <Button variant="outline" data-safe disabled={reset.busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
