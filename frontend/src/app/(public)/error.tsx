"use client";

import { RetryingError } from "@/components/layout/retrying-error";

export default function PublicError({ retry }: { error: unknown; retry: () => void }) {
  return <RetryingError retry={retry} />;
}
