"use client";

import { useState } from "react";

/** The uploaded logo; if it can't be loaded (removed, offline), the built-in mark shows instead. */
export function LogoImage({ src, className, children }: { src: string; className?: string; children: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{children}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the uploaded logo is already resized (160 px WebP)
    <img src={src} alt="" width={32} height={32} className={className} draggable={false} onError={() => setFailed(true)} />
  );
}
