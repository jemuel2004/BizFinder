"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ServerCrash } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";

const EVERY_S = 10;
const TRIES = 8;

/**
 * What a page shows when its data couldn't load. Usually the API is restarting, or sleeping on a
 * free hosting plan and taking about a minute to wake up, so the page quietly tries again every
 * few seconds (Next.js's retry() fetches the data again) before asking the visitor to.
 */
export function RetryingError({ retry, home = "/" }: { retry: () => void; home?: string }) {
  const [tries, setTries] = useState(0);
  const [left, setLeft] = useState(EVERY_S);
  const waiting = tries < TRIES;

  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => {
      setLeft((s) => {
        if (s > 1) return s - 1;
        setTries((t) => t + 1);
        retry();
        return EVERY_S;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [waiting, retry]);

  return (
    <div className="page grid min-h-[60vh] place-items-center py-16 text-center">
      <div className="max-w-md">
        <div className={`mx-auto grid size-14 place-items-center rounded-2xl ${waiting ? "bg-primary-soft text-primary-ink" : "bg-danger-soft text-danger-ink"}`}>
          {waiting ? <RefreshCw className="size-7 animate-spin [animation-duration:2.4s]" /> : <ServerCrash className="size-7" />}
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">{waiting ? "BizFinder is waking up" : "This page couldn't load"}</h1>
        <p className="mt-2 text-sm text-muted">
          {waiting
            ? `The server is starting. After a quiet period this can take up to a minute. Trying again in ${left} s…`
            : "The server still isn't answering. Check your connection, or try again in a moment."}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={() => { setTries(0); setLeft(EVERY_S); retry(); }}><RefreshCw /> Try now</Button>
          <ButtonLink href={home} variant="secondary">Go home</ButtonLink>
        </div>
      </div>
    </div>
  );
}
