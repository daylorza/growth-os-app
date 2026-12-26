'use client'

import { Download, RefreshCw } from 'lucide-react'
import type { ImageGenerationHandle, ImageGenerationProps } from 'img-fx'
import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react'
import { COVER_LOOKS, drawCover } from '../lib/cover'
import { useReducedMotion } from '../lib/theme'
import { Button, Field, Input } from './ui'

type Loader = ComponentType<ImageGenerationProps & { ref?: Ref<ImageGenerationHandle> }>

/** The hook as a cover image. Drawn here, saved to this device, never uploaded. */
export function CoverMaker({ id, hook, by }: { id: string; hook: string; by: string }) {
  const [own, setOwn] = useState<string | null>(null)
  const text = own ?? hook
  const [cover, setCover] = useState<{ src: string; look: number; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [Fx, setFx] = useState<{ View: Loader } | null>(null)
  const fx = useRef<ImageGenerationHandle>(null)
  const still = useReducedMotion()

  const make = async (look: number) => {
    setError(null)
    try {
      // three.js is only fetched when a cover is actually wanted.
      if (!Fx && !still) setFx({ View: (await import('img-fx')).ImageGeneration as Loader })
      setCover({ src: await drawCover(text, by, look), look, text })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const src = cover?.src
  useEffect(() => {
    if (!src || !fx.current) return
    if (fx.current.isImageActive()) fx.current.triggerRegenerate({ durationMs: 900 })
    else fx.current.triggerReveal({ hold: 'manual' })
  }, [src, Fx])

  return (
    <section aria-label="Cover" className="well grid gap-5 rounded-2xl p-4 sm:grid-cols-[1fr_auto]">
      <div className="flex min-w-0 flex-col items-start gap-3">
        <div>
          <h3 className="text-sm font-medium">Cover</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">Turn the opening hook into a 1080 × 1920 cover, with the words clear of TikTok’s buttons.</p>
        </div>
        <Field label="Words on the cover" className="w-full">{(f) => <Input id={f} value={text} maxLength={120} onChange={(e) => setOwn(e.target.value)} />}</Field>
        <div className="mt-auto flex flex-wrap gap-2">
          {!cover || cover.text !== text ? (
            <Button disabled={!text.trim()} onClick={() => make(cover?.look ?? 0)}>{cover ? 'Update the cover' : 'Make a cover'}</Button>
          ) : (
            <>
              <Button onClick={() => make((cover.look + 1) % COVER_LOOKS)}><RefreshCw size={14} aria-hidden /> Another look</Button>
              <a className="edge inline-flex min-h-10 items-center gap-1.5 rounded-full bg-fg/7 px-4.5 text-sm font-medium hover:bg-fg/12" href={cover.src} download={`${id}-cover.png`}><Download size={14} aria-hidden /> Save PNG</a>
            </>
          )}
        </div>
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
      {cover && (
        <div className="justify-self-center">
          {Fx && !still ? (
            <Fx.View ref={fx} preset="pixels-organic" images={[cover.src]} role="img" aria-label={`Cover reading: ${cover.text}`}><div style={{ width: 180, height: 320, borderRadius: 18 }} /></Fx.View>
          ) : (
            // A data URL drawn on this page: there is nothing for the image optimiser to do.
            <img src={cover.src} alt={`Cover reading: ${cover.text}`} width={180} height={320} className="rounded-[1.125rem]" />
          )}
        </div>
      )}
    </section>
  )
}
