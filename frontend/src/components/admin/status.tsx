import { CheckCircle2, CircleAlert, Clock, Loader2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/bits";

/** Batch and job states with an icon + label (status color never carries meaning alone). */
export function ImportStatus({ status }: { status: string }) {
  const map: Record<string, { tone: "success" | "warning" | "danger" | "primary" | "neutral"; icon: typeof Clock; label: string }> = {
    queued: { tone: "neutral", icon: Clock, label: "Waiting" },
    running: { tone: "primary", icon: Loader2, label: "Running" },
    downloading: { tone: "primary", icon: Loader2, label: "Downloading" },
    reading: { tone: "primary", icon: Loader2, label: "Reading" },
    processing: { tone: "primary", icon: Loader2, label: "Processing" },
    finalizing: { tone: "primary", icon: Loader2, label: "Finishing" },
    completed: { tone: "success", icon: CheckCircle2, label: "Completed" },
    completed_with_errors: { tone: "warning", icon: CircleAlert, label: "Completed with issues" },
    needs_mapping: { tone: "warning", icon: CircleAlert, label: "Needs column mapping" },
    expanded: { tone: "neutral", icon: CheckCircle2, label: "Archive expanded" },
    failed: { tone: "danger", icon: XCircle, label: "Failed" },
    cancelled: { tone: "neutral", icon: XCircle, label: "Cancelled" },
  };
  const s = map[status] ?? { tone: "neutral" as const, icon: Clock, label: status };
  return (
    <Badge tone={s.tone}>
      <s.icon className={s.icon === Loader2 ? "animate-spin" : ""} /> {s.label}
    </Badge>
  );
}
