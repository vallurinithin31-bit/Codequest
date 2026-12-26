export default function GlobalLoading() {
  return (
    <div className="min-h-[60vh] w-full px-4 py-8 sm:px-6 lg:px-8" aria-busy="true" aria-live="polite">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="h-24 w-full animate-pulse rounded-2xl bg-bg-secondary/80" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="h-20 animate-pulse rounded-xl bg-bg-secondary/75" />
          <div className="h-20 animate-pulse rounded-xl bg-bg-secondary/75" />
          <div className="h-20 animate-pulse rounded-xl bg-bg-secondary/75" />
          <div className="h-20 animate-pulse rounded-xl bg-bg-secondary/75" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-52 animate-pulse rounded-2xl bg-bg-secondary/75" />
          <div className="h-52 animate-pulse rounded-2xl bg-bg-secondary/75" />
        </div>
      </div>
    </div>
  );
}
