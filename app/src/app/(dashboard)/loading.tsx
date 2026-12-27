export default function DashboardLoading() {
  return (
    <div aria-busy="true" aria-label="Loading workspace" className="space-y-4 py-2">
      <div className="h-9 w-56 animate-pulse rounded-2xl bg-fg/6" />
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="glass edge h-44 animate-pulse rounded-3xl" />
        ))}
      </div>
    </div>
  )
}
