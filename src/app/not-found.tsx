import Link from "next/link";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="card text-center py-16 space-y-4">
      <p className="label">404</p>
      <h1 className="text-xl font-semibold">This page doesn&apos;t exist</h1>
      <p className="text-muted text-sm max-w-md mx-auto">
        Looking for a block, transaction or account? Use the search box above — it accepts block numbers, block and
        extrinsic hashes, addresses and call names.
      </p>
      <div className="flex gap-3 justify-center pt-2">
        <Link href="/" className="btn btn-primary">
          Latest blocks
        </Link>
        <Link href="/mining" className="btn">
          Mining
        </Link>
      </div>
    </div>
  );
}
