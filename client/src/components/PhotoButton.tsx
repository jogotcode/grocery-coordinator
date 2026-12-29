import { useRef } from 'react'
import { shrinkPhoto } from '../photo.js'

/** A quiet button that asks for a picture and hands it over ready to upload. */
export function PhotoButton({ label, disabled, run, onPhoto }: {
  label: string
  disabled: boolean
  /** From `useAction`, so a picture that cannot be read shows its sentence. */
  run(action: () => Promise<void>): void
  onPhoto(photo: Blob): void | Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className="quiet photo-button" disabled={disabled} onClick={() => input.current!.click()}>
        {label}
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(event) => {
        const file = event.target.files?.[0]
        // Cleared, so choosing the same file again still counts.
        event.target.value = ''
        if (file) run(async () => onPhoto(await shrinkPhoto(file)))
      }} />
    </>
  )
}
