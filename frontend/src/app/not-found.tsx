import { MapPinOff } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-[70vh] place-items-center px-4 py-16 text-center">
      <div className="max-w-md">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary-ink">
          <MapPinOff className="size-7" />
        </div>
        <p className="mt-6 text-sm font-medium text-primary">404</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">We couldn&apos;t find that place</h1>
        <p className="mt-2 text-sm text-muted">It may have moved, merged with another record, or never been on the map.</p>
        <div className="mt-6 flex justify-center gap-2">
          <ButtonLink href="/directory">Search the directory</ButtonLink>
          <ButtonLink href="/" variant="secondary">Go home</ButtonLink>
        </div>
      </div>
    </div>
  );
}
