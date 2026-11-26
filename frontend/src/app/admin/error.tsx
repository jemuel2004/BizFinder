"use client";

import { RetryingError } from "@/components/layout/retrying-error";

export default function ConsoleError({ retry }: { error: unknown; retry: () => void }) {
  return <RetryingError retry={retry} home="/admin" />;
}
