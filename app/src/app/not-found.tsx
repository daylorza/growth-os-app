import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center gap-4 px-6">
      <p className="label text-muted">404</p>
      <h1 className="text-3xl tracking-tight">That page does not exist</h1>
      <p className="text-sm text-muted">Nothing here was lost. Head back to the Overview.</p>
      <Link href="/" className="mt-2 inline-flex min-h-10 items-center rounded-full bg-fg px-5 text-sm font-medium text-ink-950 hover:opacity-90">
        Back to Overview
      </Link>
    </main>
  )
}
