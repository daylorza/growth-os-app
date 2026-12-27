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
import { useSyncStatus } from '../lib/store'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('glass edge rounded-3xl p-5 sm:p-6', className)}>{children}</section>
}

export function CardTitle({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      {icon && <span className="text-muted">{icon}</span>}
      <h2 className="text-[0.9375rem]">{children}</h2>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  )
}

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger'
const tones: Record<Tone, string> = {
  neutral: 'bg-fg/7 text-fg',
  accent: 'bg-accent/12 text-accent',
  ok: 'bg-ok/12 text-ok',
  warn: 'bg-warn/12 text-warn',
  danger: 'bg-danger/12 text-danger',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'btn-primary',
  secondary: 'text-fg bg-fg/7 ring-1 ring-inset ring-fg/6 hover:bg-fg/12',
  ghost: 'text-muted hover:text-fg hover:bg-fg/8',
  danger: 'text-danger bg-danger/10 hover:bg-danger/18',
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
        'inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'min-h-7 px-3 py-1 text-xs' : 'min-h-10 px-4.5 py-2 text-sm',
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
    <span role="alert" className="inline-flex flex-wrap items-center gap-2 rounded-2xl bg-warn/10 ring-1 ring-inset ring-warn/40 p-2 pl-3 text-sm text-fg">
      <span>{message}</span>
      <Button size="sm" variant="danger" disabled={props.disabled} onClick={() => { if (!props.disabled) { setConfirming(false); onConfirm() } }}>Confirm</Button>
      <Button size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
    </span>
  )
}

const inputBase =
  'well w-full rounded-xl px-3.5 py-2.5 text-sm text-fg placeholder:text-faint read-only:opacity-80'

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
      <label htmlFor={id} className="text-xs text-muted">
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
  const syncError = useSyncStatus().error
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div ref={dialogRef} role="dialog" aria-modal aria-labelledby={titleId} tabIndex={-1} className="relative flex h-full w-full max-w-2xl flex-col bg-ink-800 shadow-2xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-3xl">
        <header className="flex items-center gap-3 border-b border-ink-700 px-4 py-3 sm:px-6">
          <div id={titleId} className="min-w-0 flex-1 text-base font-medium tracking-tight">{title}</div>
          <Button variant="ghost" size="sm" className="min-h-11 min-w-11" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {syncError && <div role="status" className="mb-4"><Notice tone="warn">{syncError}</Notice></div>}
          {children}
        </div>
        {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-ink-700 px-4 py-4 sm:px-6">{footer}</footer>}
      </div>
    </div>
  )
}

export function PageHeader({ eyebrow, title, right, children }: { eyebrow: string; title: string; right?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="label text-muted">{eyebrow}</p>
        <h1 className="mt-1.5 text-3xl tracking-[-0.03em] sm:text-[2.25rem] sm:leading-[1.1]">{title}</h1>
        {children && <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-muted">{children}</p>}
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
      <div className="flex items-start justify-between text-sm text-muted">
        <span>{label}</span>
        {icon && <span className="text-muted">{icon}</span>}
      </div>
      <div className="figure mt-4 text-3xl">{value}</div>
      {note && <div className="mt-2 text-sm leading-relaxed text-muted">{note}</div>}
    </Card>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-600 px-5 py-8 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  )
}

export function CopyButton({ text, label = 'Copy', size = 'sm' }: { text: string; label?: string; size?: 'sm' | 'md' }) {
  const [copied, setCopied] = useState<'ok' | 'err' | null>(null)
  return (
    <Button
      size={size}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied('ok')
        } catch {
          setCopied('err')
        }
        setTimeout(() => setCopied(null), 1500)
      }}
    >
      {copied === 'ok' ? 'Copied' : copied === 'err' ? 'Copy failed' : label}
    </Button>
  )
}

export function Notice({ tone = 'warn', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx('rounded-xl px-3.5 py-2.5 text-xs leading-relaxed', tones[tone])}>{children}</div>
}

export const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-xs text-muted tabular-nums">{children}</span>

export function Checkbox({ checked, onChange, label, strike = true }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; strike?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-full border-[1.5px] border-faint checked:border-accent checked:bg-accent"
      />
      <span className={cx(checked && strike && 'text-muted line-through')}>{label}</span>
    </label>
  )
}

/** `pct: null` means unknown (no baseline): an empty dashed track, never a bar at zero. A real 0 still renders as 0%. */
export function ProgressBar({ pct, label }: { pct: number | null; label: string }) {
  if (pct == null) return <div className="h-2 w-full rounded-full border border-dashed border-ink-600" role="img" aria-label={`${label}: unknown`} />
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-fg/8" role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full spectrum rounded-full transition-[width] duration-700" style={{ width: `${pct}%` }} />
    </div>
  )
}
