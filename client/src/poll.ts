import { useEffect } from 'react'

const EVERY_MS = 4000

/**
 * Calls `check` now, every 4 seconds while the page is visible, and when it becomes visible.
 * Returns how to stop.
 */
export function startPolling(check: () => void) {
  const whenVisible = () => {
    if (document.visibilityState === 'visible') check()
  }
  check()
  const timer = setInterval(whenVisible, EVERY_MS)
  document.addEventListener('visibilitychange', whenVisible)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', whenVisible)
  }
}

export function usePoll(check: () => void) {
  useEffect(() => startPolling(check), [check])
}
