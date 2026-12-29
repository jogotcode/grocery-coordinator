import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { News } from './components/News.js'
import type { Problem } from './list.js'
import { useSession } from './session.js'

type Variant = 'primary' | 'outline' | 'light'

/** For links that look like buttons. */
export const buttonClass = (variant: Variant) => `button button-${variant}`

export function Button({ variant = 'primary', className = '', type = 'button', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`${buttonClass(variant)} ${className}`} {...props} />
}

const ICONS = { plus: 'M4 10 H16 M10 4 V16', minus: 'M4 10 H16', back: 'M12.5 4 L6.5 10 L12.5 16', forward: 'M7.5 4 L13.5 10 L7.5 16', close: 'M5 5 L15 15 M15 5 L5 15' }

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconButton({ label, icon, filled = false, onDark = false, className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string; icon: keyof typeof ICONS; filled?: boolean; onDark?: boolean
  }) {
  const look = icon === 'back' ? 'icon-back' : filled ? 'icon-filled' : onDark ? 'icon-on-dark' : 'icon-lined'
  return (
    <button type="button" aria-label={label} className={`icon-button ${look} ${className}`} {...props}>
      <Icon name={icon} />
    </button>
  )
}

export function Field({ label, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} />
    </div>
  )
}

export function Heading({ children }: { children: ReactNode }) {
  // Focusable from code, for when what had the focus is gone.
  return <h1 className="heading" tabIndex={-1}>{children}</h1>
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null
}

/** One request at a time: whether it is running, and the sentence to show if it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, clear: () => setError('') }
}

/** Back to the screen before this one, or to the items when this was the first one opened here. */
export function useBack(fallback = '/') {
  const navigate = useNavigate()
  // The router numbers its history entries; the location's own key does not survive a replace.
  return () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback, { replace: true }))
}

/**
 * Bottom tabs on a phone, a side menu on a computer. A focused screen has no tabs on a phone.
 * `problem` stays in view above the tabs, however far the list is scrolled.
 */
export function Shell({ active, focused = false, tiles = false, problem, children }: {
  active: 'items' | 'scan' | 'recipes' | 'members'
  focused?: boolean
  /** A screen of item tiles, which takes narrower margins on a phone. */
  tiles?: boolean
  problem?: Problem | null
  children: ReactNode
}) {
  const { me } = useSession()
  useEffect(() => {
    // The tile that was tapped stays clear of the message about it.
    if (problem) document.querySelector('.tile-open')?.scrollIntoView({ block: 'nearest' })
  }, [problem])
  const tab = (name: typeof active, to: string, text: string) => (
    <Link to={to} aria-current={active === name ? 'page' : undefined}>{text}</Link>
  )
  return (
    <div className={['shell', focused && 'shell-focused', tiles && 'shell-tiles'].filter(Boolean).join(' ')}>
      <nav aria-label="Main">
        <div className="shell-title">{me?.household?.name}</div>
        {tab('items', '/', 'Items')}
        {tab('scan', '/scan', 'Scan')}
        {tab('recipes', '/recipes', 'Recipes')}
        {tab('members', '/members', 'Members')}
      </nav>
      <main>
        {!focused && <News />}
        {children}
        {/* The key makes a screen reader say the same sentence again when it happens again. */}
        {problem && <p key={problem.at} className="problem" role="alert">{problem.text}</p>}
      </main>
    </div>
  )
}

/**
 * A button marked `data-safe` gets the focus, for questions that destroy something.
 * While `busy`, Escape does not close it; its Cancel button should be disabled too.
 */
export function Dialog({ title, busy = false, children, onClose }:
  { title: string; busy?: boolean; children: ReactNode; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  // A layout effect, so closing happens while the dialog is still on the page and focus returns.
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-safe]')?.focus()
    return () => dialog.close()
  }, [])
  // On the document: the pressed button is disabled by now, so the focus is no longer inside.
  // Stopping the key itself, because the browser lets a second Escape past `cancel`.
  useEffect(() => {
    if (!busy) return
    const hold = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    document.addEventListener('keydown', hold)
    return () => document.removeEventListener('keydown', hold)
  }, [busy])
  return (
    // The close event also follows the effect's own cleanup; only a dialog left closed counts.
    <dialog ref={ref} aria-labelledby={id} onCancel={(event) => { if (busy) event.preventDefault() }}
      onClose={() => { if (!ref.current?.open) onClose() }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  )
}
