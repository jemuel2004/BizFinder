"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { act, send } from "@/lib/client";

/** Starts a background job (POST endpoint) and refreshes the page. */
export function JobButton({ url, label, success, confirmText, variant = "secondary" }: { url: string; label: string; success: string; confirmText?: string; variant?: "primary" | "secondary" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      loading={busy}
      onClick={async () => {
        if (confirmText && !confirm(confirmText)) return;
        setBusy(true);
        if (await act(() => send(url, "POST", {}), { success })) router.refresh();
        setBusy(false);
      }}
    >
      {label}
    </Button>
  );
}
