import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router'
import { useList } from '../list.js'
import { queueOwner } from '../queue.js'
import { scanFor, type Scan as ScanStore, type ScanState } from '../scan.js'
import { useSession } from '../session.js'
import { Button, ErrorText, Heading, Shell } from '../ui.js'
import { Receipt } from './Receipt.js'

export function Scan() {
  const { me } = useSession()
  const [scan] = useState(() => scanFor(queueOwner(me!.user.id, me!.household!.id)))
  const state = useSyncExternalStore(scan.subscribe, scan.snapshot)
  const navigate = useNavigate()
  // Also on coming back here, if the tab was left while the shop was on its way.
  useEffect(() => {
    if (!state.finished) return
    scan.shown()
    navigate(`/shop/${state.finished}`, { replace: true })
  }, [scan, state.finished, navigate])
  return state.draft
    ? <Receipt scan={scan} draft={state.draft} state={state} />
    : <Start scan={scan} state={state} />
}

/** Made up, to show what to point the camera at. */
const SAMPLE = [['Bananas', '1.49'], ['Milk x2', '7.18'], ['Avocado x2', '3.00'], ['Trash bags x2', '17.98'],
  ['Sourdough', '5.50']] as const

function Start({ scan, state }: { scan: ScanStore; state: ScanState }) {
  const { data, error, problem } = useList()
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const reading = state.progress !== null

  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Cleared, so choosing the same file again still counts.
    event.target.value = ''
    if (file && data) void scan.read(file, data)
  }

  return (
    <Shell active="scan" problem={problem}>
      <div className="scan">
        <Heading>Scan your receipt</Heading>
        <p className="lead">Items that match your list get marked down.</p>
        {state.typed === null ? (
          <>
            <div className="scan-frame">
              <span className="corner" /><span className="corner" /><span className="corner" /><span className="corner" />
              {reading ? (
                <div className="scan-reading">
                  <p role="status">Reading your receipt…</p>
                  <progress aria-label="Reading your receipt" max={1} value={state.progress!} />
                </div>
              ) : (
                <div className="sample" aria-hidden="true">
                  <div className="sample-store">Store A</div>
                  {SAMPLE.map(([name, price]) => <div key={name}><span>{name}</span><span>{price}</span></div>)}
                  <div className="sample-total"><span>Total</span><span>35.15</span></div>
                </div>
              )}
            </div>
            <p className="scan-note">The photo is read on this device. It is not uploaded or kept.</p>
            <ErrorText>{state.error || error}</ErrorText>
            <div className="scan-actions">
              {reading ? <Button variant="outline" onClick={() => scan.cancel()}>Cancel</Button> : (
                <>
                  <Button disabled={!data} onClick={() => camera.current!.click()}>Take photo</Button>
                  <Button variant="outline" disabled={!data} onClick={() => library.current!.click()}>
                    Upload a photo instead
                  </Button>
                  <button type="button" className="quiet" onClick={() => scan.type('')}>Type it in instead</button>
                </>
              )}
            </div>
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chosen} />
            <input ref={library} type="file" accept="image/*" hidden onChange={chosen} />
          </>
        ) : (
          <form className="scan-typing" noValidate onSubmit={(event) => {
            event.preventDefault()
            if (data) scan.useTyped(data)
          }}>
            <div className="field">
              <label htmlFor="receipt-lines">Receipt lines</label>
              <p id="receipt-hint">One on each line, with its price: Milk 3.59</p>
              <textarea id="receipt-lines" aria-describedby="receipt-hint" rows={10} autoFocus value={state.typed}
                onChange={(event) => scan.type(event.target.value)} />
            </div>
            <ErrorText>{state.error || error}</ErrorText>
            <div className="scan-actions">
              <Button type="submit" disabled={!data || !state.typed.trim()}>Use these lines</Button>
              <button type="button" className="quiet" onClick={() => scan.type(null)}>Back to scanning</button>
            </div>
          </form>
        )}
      </div>
    </Shell>
  )
}
