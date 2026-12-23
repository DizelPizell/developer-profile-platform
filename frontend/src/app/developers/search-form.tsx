import Link from "next/link";

import { CHIP } from "@/app/u/[slug]/project-github";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TECHNOLOGY_MAX_LENGTH, type CatalogQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

import {
  catalogHref,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  TECHNOLOGIES_MAX,
  withoutTechnology,
} from "./search";

/** A plain GET form: works without JavaScript, a new search starts from page 1. */
export function SearchForm({ query }: { query: CatalogQuery }) {
  const { q, technologies } = query;
  const full = technologies.length >= TECHNOLOGIES_MAX;

  return (
    <div className="flex flex-col gap-4 bg-panel p-4 shadow-panel sm:p-6">
      <form
        // A link changes the search without a reload: typed, unsent text must not stay.
        key={catalogHref(query)}
        action="/developers"
        role="search"
        className={cn(
          "grid items-start gap-x-5 gap-y-4",
          full ? "sm:grid-cols-[1fr_auto]" : "sm:grid-cols-[1fr_1fr_auto]",
        )}
      >
        {technologies.map((name) => (
          <input key={name} type="hidden" name="technology" value={name} />
        ))}
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="catalog-q">Имя или заголовок</Label>
          <Input
            id="catalog-q"
            name="q"
            defaultValue={q}
            minLength={SEARCH_MIN_LENGTH}
            maxLength={SEARCH_MAX_LENGTH}
            aria-describedby="catalog-q-hint"
          />
          <p id="catalog-q-hint" className="text-sm text-text-muted">
            От {SEARCH_MIN_LENGTH} символов
          </p>
        </div>
        {!full && (
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="catalog-technology">Технология</Label>
            <Input
              id="catalog-technology"
              name="technology"
              maxLength={TECHNOLOGY_MAX_LENGTH}
              aria-describedby="catalog-technology-hint"
            />
            <p id="catalog-technology-hint" className="text-sm text-text-muted">
              Название целиком, например React
            </p>
          </div>
        )}
        <Button type="submit" variant="label" className="sm:mt-7">
          Найти
        </Button>
      </form>

      {(q || technologies.length > 0) && (
        <div className="flex flex-wrap items-center gap-3 border-t-4 border-outline pt-4 text-sm">
          {technologies.length > 0 && <span className="text-text-muted">Выбрано:</span>}
          {technologies.map((name) => (
            <Link
              key={name}
              href={withoutTechnology(query, name)}
              prefetch={false}
              aria-label={`Убрать: ${name}`}
              className={cn(CHIP, "bg-accent!")}
            >
              {name} ×
            </Link>
          ))}
          <Link href="/developers" className="text-text-muted underline underline-offset-4">
            Сбросить всё
          </Link>
        </div>
      )}
      {full && (
        <p className="text-sm text-text-muted">
          Можно выбрать до трёх технологий. Чтобы добавить другую, уберите одну из выбранных.
        </p>
      )}
    </div>
  );
}
