"use client";

import { useEffect, useState } from "react";
import type { Suggestion } from "@bizfinder/shared/types";
import { placePath } from "@bizfinder/shared/format";
import { getJson } from "@/lib/client";

/** Debounced typeahead against /api/search/suggest. */
export function useSuggest(q: string, delay = 160) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing results for a short query
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      getJson<{ items: Suggestion[] }>(`/api/search/suggest?q=${encodeURIComponent(term)}`, ctrl.signal)
        .then((r) => setItems(r.items))
        .catch(() => {})
        .finally(() => setLoading(false));
    }, delay);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, delay]);
  return { items, loading };
}

export function suggestionHref(s: Suggestion) {
  if (s.kind === "poi") return placePath(s);
  if (s.kind === "area") return `/areas/${s.code}`;
  return `/directory?sub=${s.id}`;
}
