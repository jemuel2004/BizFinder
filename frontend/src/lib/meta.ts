import "server-only";
import { cache } from "react";
import type { Meta } from "@bizfinder/shared/types";
import { api } from "./api";

/** Site settings, categories and totals (cached briefly and cleared when staff change settings; null when the backend is unreachable). */
export const getMeta = cache(async (): Promise<Meta | null> => {
  try {
    return await api<Meta>("/api/meta", { revalidate: 60, tags: ["meta"] });
  } catch {
    return null;
  }
});
