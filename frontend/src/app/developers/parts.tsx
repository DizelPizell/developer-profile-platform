import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";

// Shared by the catalog and the recruiter's saved list: both show the same cards.

export function LinkButton({
  href,
  variant = "secondary",
  children,
}: {
  href: string;
  variant?: ComponentProps<typeof Button>["variant"];
  children: ReactNode;
}) {
  return (
    <Button asChild variant={variant}>
      <Link href={href} prefetch={false}>
        {children}
      </Link>
    </Button>
  );
}

/** A panel in place of the cards. */
export function Message({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col items-start gap-3 bg-panel p-4 shadow-panel sm:p-6">
      <h2 className="caps-label text-label">{title}</h2>
      <p>{text}</p>
      {children}
    </section>
  );
}

/** The order of the cards and where their content comes from. */
export function ListCaption({ order }: { order: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p>{order}</p>
      <p className="text-sm text-text-muted">Тексты — от авторов · Аватары — источник: GitHub</p>
    </div>
  );
}

export function PageNav({
  page,
  nextPage,
  href,
}: {
  page: number;
  nextPage: number | null;
  href: (page: number) => string;
}) {
  return (
    <nav aria-label="Страницы" className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
      <span>{page > 1 && <LinkButton href={href(page - 1)}>‹ Назад</LinkButton>}</span>
      <span className="text-text-muted">Страница {page}</span>
      <span className="text-right">
        {nextPage !== null && <LinkButton href={href(nextPage)}>Дальше ›</LinkButton>}
      </span>
    </nav>
  );
}
