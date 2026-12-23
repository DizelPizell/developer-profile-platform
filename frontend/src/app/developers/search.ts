import type { CatalogQuery } from "@/lib/api";

// The whole state of the catalog is in the address (DESIGN.md).

/** API limits (ADR-0035). */
export const TECHNOLOGIES_MAX = 3;
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;

type SearchParams = Record<string, string | string[] | undefined>;

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function isSelected(query: CatalogQuery, name: string): boolean {
  return query.technologies.some((selected) => sameName(selected, name));
}

/** Blank values are dropped; names that differ only in case are one technology. */
export function parseSearch({ q, technology, page }: SearchParams): CatalogQuery {
  const names = [technology ?? []].flat().map((name) =>
    // As the API stores them.
    name.trim().replace(/\s+/g, " "),
  );
  const number = [page].flat()[0]?.trim() || "1";
  return {
    q: [q].flat()[0]?.trim() ?? "",
    technologies: names.filter(
      (name, index) => name && names.findIndex((other) => sameName(other, name)) === index,
    ),
    // 0 for what is not a number: the API answers 422, as to any other wrong page.
    page: /^\d+$/.test(number) ? Number(number) : 0,
  };
}

export function catalogHref({ q, technologies, page }: CatalogQuery): string {
  const params = new URLSearchParams();
  if (q) {
    params.set("q", q);
  }
  for (const name of technologies) {
    params.append("technology", name);
  }
  if (page > 1) {
    params.set("page", String(page));
  }
  return params.size > 0 ? `/developers?${params}` : "/developers";
}

/** The same search with the technology added, from page 1. */
export function withTechnology(query: CatalogQuery, name: string): string {
  return catalogHref({ ...query, technologies: [...query.technologies, name], page: 1 });
}

/** The same search without the technology, from page 1. */
export function withoutTechnology(query: CatalogQuery, name: string): string {
  return catalogHref({
    ...query,
    technologies: query.technologies.filter((selected) => selected !== name),
    page: 1,
  });
}
