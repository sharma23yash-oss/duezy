'use client'

import { useEffect, useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

// Turns on the offline page, and warns when the connection drops while a
// page is already open.
export function Pwa() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .catch((error) => console.error('Offline page is not available:', error))
  }, [])

  return (
    <div role="status">
      {!online && <p className="offline">You are offline. What you see may be out of date, and changes will not be saved.</p>}
    </div>
  )
}
