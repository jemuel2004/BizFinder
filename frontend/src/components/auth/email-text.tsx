import { Fragment } from "react";
import { cn } from "@/lib/utils";

/**
 * An email address that wraps after "@" or a dot on narrow screens (browser-a2.<wbr>example@<wbr>…), and
 * only mid-word when a piece is still too long, instead of breaking anywhere ("br / owser…"). Copying
 * it copies the plain address: <wbr> adds no characters.
 */
export function EmailText({ email, className }: { email: string; className?: string }) {
  return (
    <span className={cn("[overflow-wrap:anywhere]", className)}>
      {email.split(/([@.])/).map((piece, i) => (
        <Fragment key={i}>
          {piece}
          {piece === "@" || piece === "." ? <wbr /> : null}
        </Fragment>
      ))}
    </span>
  );
}
