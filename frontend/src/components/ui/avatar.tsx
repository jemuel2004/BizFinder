import { cn } from "@/lib/utils";

const GRADIENTS = [
  "from-[#3b66f5] to-[#1a36a8]", "from-[#f76707] to-[#c2410c]", "from-[#0ca678] to-[#087f5b]",
  "from-[#ae3ec9] to-[#7b2a92]", "from-[#e03131] to-[#a51d1d]", "from-[#1098ad] to-[#0b7285]",
];

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "?";

/**
 * A staff member's profile photo, or their initials on a colour picked from their name.
 * `size` is in CSS pixels; the small (192 px) photo stays sharp up to 96 px on any screen,
 * larger avatars use the 640 px photo.
 */
export function Avatar({ name, src, srcLarge, size = 32, className, ring }: {
  name: string; src?: string | null; srcLarge?: string | null; size?: number; className?: string; ring?: boolean;
}) {
  const pick = size > 96 && srcLarge ? srcLarge : src;
  const hash = [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full", ring && "ring-2 ring-surface", className)}
      style={{ width: size, height: size }}
    >
      {pick ? (
        // eslint-disable-next-line @next/next/no-img-element -- already resized WebP from the API
        <img src={pick} alt={name} width={size} height={size} className="size-full object-cover" draggable={false} />
      ) : (
        <span className={cn("grid size-full place-items-center bg-gradient-to-br font-semibold text-white", GRADIENTS[hash % GRADIENTS.length])} style={{ fontSize: Math.max(10, size * 0.38) }} aria-label={name}>
          {initials(name)}
        </span>
      )}
    </span>
  );
}
