import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">The address may be wrong, or the page may have moved.</p>
      <Link href="/app" className="mt-2 text-sm font-medium text-primary underline underline-offset-4">Go to the dashboard</Link>
    </main>
  );
}
