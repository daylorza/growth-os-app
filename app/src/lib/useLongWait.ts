import { useEffect, useState } from 'react'

/** True once `active` has held for `ms`. Short waits show nothing, so quick saves never flicker. */
export function useLongWait(active: boolean, ms = 2000) {
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (!active) return
    const t = setTimeout(() => setLong(true), ms)
    return () => {
      clearTimeout(t)
      setLong(false)
    }
  }, [active, ms])
  return active && long
}
