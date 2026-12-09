"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Route-level error boundary. Without it an unexpected exception in any page
 * (e.g. a malformed RPC response) blanks the whole explorer.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="card text-center py-16 space-y-4">
      <p className="label">Error</p>
      <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
      <p className="text-muted text-sm max-w-md mx-auto break-words">
        {error.message || "An unexpected error occurred."}
      </p>
      <div className="flex gap-3 justify-center pt-2">
        <button type="button" className="btn btn-primary" onClick={reset}>
          Try again
        </button>
        <Link href="/" className="btn">
          Latest blocks
        </Link>
      </div>
    </div>
  );
}
