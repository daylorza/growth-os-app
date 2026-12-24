'use client'

import { X } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cx } from '../lib/cx'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('glass-panel rounded-[28px] p-6 sm:p-7', className)}>{children}</section>
}

export function CardTitle({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      {icon && <span className="text-accent">{icon}</span>}
      <h2 className="text-[11px] font-medium tracking-[0.2em] text-muted uppercase">{children}</h2>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  )
}

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger'
const tones: Record<Tone, string> = {
  neutral: 'bg-white/55 text-fg border border-white/75',
  accent: 'bg-accent/10 text-accent border border-accent/25',
  ok: 'bg-[#ebf2ee]/85 text-ok border border-ok/25',
  warn: 'bg-[#f6ede0]/90 text-warn border border-warn/30',
  danger: 'bg-[#f7e8e8]/90 text-danger border border-danger/30',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-[#fffaf7] hover:bg-accent-strong font-medium shadow-[0_6px_18px_rgba(83,46,38,0.22)]',
  secondary: 'glass-pill text-fg hover:bg-white/75 font-medium',
  ghost: 'text-muted hover:text-fg hover:bg-white/45',
  danger: 'bg-[#fae6e6]/90 text-danger hover:bg-[#f6d5d5] border border-danger/30 font-medium',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-2 text-sm',
        variants[variant],
        className,
      )}
    />
  )
}

export function ConfirmButton({ message, onConfirm, children, ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { message: string; onConfirm: () => void; variant?: Variant; size?: 'sm' | 'md' }) {
  const [confirming, setConfirming] = useState(false)
  if (!confirming) return <Button {...props} onClick={() => setConfirming(true)}>{children}</Button>
  return (
    <span role="alert" className="inline-flex flex-wrap items-center gap-2 rounded-2xl border border-warn/40 bg-[#faf2e6] p-2.5 text-sm text-fg shadow-sm">
      <span>{message}</span>
      <Button size="sm" variant="danger" disabled={props.disabled} onClick={() => { if (!props.disabled) { setConfirming(false); onConfirm() } }}>Confirm</Button>
      <Button size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
    </span>
  )
}

const inputBase =
  'w-full rounded-2xl border border-ink-600/55 bg-white/60 px-3.5 py-2 text-sm text-fg placeholder:text-faint shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] focus:border-accent focus:bg-white/80'

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  children: (id: string) => ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-faint">{hint}</p>}
    </div>
  )
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputBase, p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea rows={3} {...p} className={cx(inputBase, 'resize-y', p.className)} />
)

export function Select<T extends string>({
  options,
  value,
  onChange,
  ...p
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & {
  options: Record<T, string> | readonly T[]
  value: T
  onChange: (v: T) => void
}) {
  const entries = Array.isArray(options)
    ? (options as readonly T[]).map((o) => [o, o] as const)
    : (Object.entries(options) as [T, string][])
  return (
    <select {...p} value={value} onChange={(e) => onChange(e.target.value as T)} className={cx(inputBase, p.className)}>
      {entries.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  )
}

export function Drawer({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const titleId = useId()
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    dialog?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
      } else if (e.key === 'Tab' && dialog) {
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'))
          .filter((el) => !el.closest('[hidden], [inert], [aria-hidden="true"]') && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')
        const first = controls[0]
        const last = controls.at(-1)
        if (!first || !last) {
          e.preventDefault()
          dialog.focus()
        } else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog || !dialog.contains(document.activeElement))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-[#3a251f]/35 backdrop-blur-xs" onClick={onClose} aria-hidden />
      <div ref={dialogRef} role="dialog" aria-modal aria-labelledby={titleId} tabIndex={-1} className="relative flex h-full w-full max-w-2xl flex-col border-l border-white/70 bg-[#f1e5df]/95 shadow-2xl backdrop-blur-xl">
        <header className="flex items-center gap-3 border-b border-ink-600/35 px-4 py-4 sm:px-6">
          <div id={titleId} className="min-w-0 flex-1 text-base font-medium">{title}</div>
          <Button variant="ghost" size="sm" className="min-h-11 min-w-11" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={1.6} />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-ink-600/35 bg-white/40 px-4 py-4 sm:px-6">{footer}</footer>}
      </div>
    </div>
  )
}

export function PageHeader({ eyebrow, title, right, children }: { eyebrow: string; title: string; right?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="text-[10px] font-medium tracking-[0.22em] text-muted uppercase">{eyebrow}</p>
        <h1 className="mt-1.5 text-2xl font-extralight tracking-[0.02em] text-fg sm:text-3xl">{title}</h1>
        {children && <p className="mt-2.5 max-w-2xl text-sm font-light leading-relaxed text-muted">{children}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {right}
      </div>
    </header>
  )
}

export function Stat({ label, value, icon, note }: { label: string; value: ReactNode; icon?: ReactNode; note?: ReactNode }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between text-[10px] font-medium tracking-[0.18em] text-muted uppercase">
        <span>{label}</span>
        {icon && <span className="glass-orb flex size-9 items-center justify-center rounded-full text-accent">{icon}</span>}
      </div>
      <div className="mt-3 text-4xl font-extralight tracking-tight tabular-nums text-fg">{value}</div>
      {note && <div className="mt-2 text-[11px] leading-relaxed text-muted">{note}</div>}
    </Card>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-600/55 bg-white/30 px-5 py-8 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  )
}

export function CopyButton({ text, label = 'Copy', size = 'sm' }: { text: string; label?: string; size?: 'sm' | 'md' }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size={size}
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  )
}

export function Notice({ tone = 'warn', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx('rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed', tones[tone])}>{children}</div>
}

export const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-xs text-muted">{children}</span>

export function Checkbox({ checked, onChange, label, strike = true }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; strike?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-ink-600 bg-white/75 checked:border-accent checked:bg-accent"
      />
      <span className={cx(checked && strike && 'text-muted line-through')}>{label}</span>
    </label>
  )
}

/** `pct: null` means unknown (no baseline): an empty dashed track, never a bar at zero. A real 0 still renders as 0%. */
export function ProgressBar({ pct, label }: { pct: number | null; label: string }) {
  if (pct == null) return <div className="h-2.5 w-full rounded-full border border-dashed border-ink-600/70 bg-white/25" role="img" aria-label={`${label}: unknown`} />
  const clamped = Math.max(0, Math.min(100, pct))
  return (
    <div
      className="relative h-2.5 w-full overflow-hidden rounded-full border border-white/70 bg-[#b89a8f]/35 shadow-[inset_0_1px_2px_rgba(74,48,41,0.16)]"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-[#fff8f4] via-[#fdf1ea] to-[#ffffff] shadow-[0_0_12px_rgba(255,255,255,0.85)] transition-[width] duration-700"
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}
