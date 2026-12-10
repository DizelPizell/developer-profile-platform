import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

/**
 * A section heading of the mockups: a square marker, the title, a rule and an
 * optional mark on the right (the public page puts «От автора» there).
 */
export function SectionHeading({
  id,
  marker,
  aside,
  children,
}: {
  id: string;
  marker: "label" | "muted";
  aside?: ReactNode;
  children: string;
}) {
  return (
    // The mark goes to a line of its own only when the longest word leaves it no room.
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex min-w-min grow basis-0 items-center gap-4">
        <span
          aria-hidden="true"
          className={cn("size-4 shrink-0", marker === "label" ? "bg-label" : "bg-text-muted")}
        />
        <h2 id={id} className="font-heading text-base leading-normal uppercase">
          {children}
        </h2>
        <span aria-hidden="true" className="h-1 grow bg-frame" />
      </div>
      {aside}
    </div>
  );
}
