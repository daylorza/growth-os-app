'use client'

import { Button, Card, CardTitle } from '../../components/ui'

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card className="mx-auto mt-12 max-w-lg">
      <CardTitle>Something went wrong on this screen</CardTitle>
      <p className="text-sm leading-relaxed text-muted">{error.message || 'An unexpected error interrupted rendering.'}</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={reset}>Try again</Button>
      </div>
    </Card>
  )
}
