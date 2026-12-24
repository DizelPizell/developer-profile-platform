import { apiFetch } from "./client";
import { invalidResponse, readCatalogPage, type CatalogPage } from "./public-profile";

// The recruiter's list of links to open profiles (ADR-0037), from the browser only.

/** The largest page the API accepts. */
export const SAVED_PAGE_MAX = 100_000;

const candidatePath = (slug: string) => `/saved-candidates/${encodeURIComponent(slug)}`;

/** The catalog's cards, the last saved first; a hidden profile is not among them. */
export async function listSavedCandidates(
  page: number,
  init: { signal?: AbortSignal } = {},
): Promise<CatalogPage> {
  return readCatalogPage(
    await apiFetch<unknown>(`/saved-candidates?page=${page}`, { signal: init.signal }),
  );
}

/** 404 for a profile that cannot be saved, 401 and 403 for anyone but a recruiter. */
export async function isCandidateSaved(
  slug: string,
  init: { signal?: AbortSignal } = {},
): Promise<boolean> {
  const body = await apiFetch<{ saved?: unknown } | undefined>(candidatePath(slug), {
    signal: init.signal,
  });
  if (typeof body?.saved !== "boolean") {
    throw invalidResponse("Unexpected saved candidate body");
  }
  return body.saved;
}

/** 204, also for a profile that is saved already. */
export function saveCandidate(slug: string): Promise<void> {
  return apiFetch<void>(candidatePath(slug), { method: "PUT" });
}

/** 204 for any slug. */
export function removeCandidate(slug: string): Promise<void> {
  return apiFetch<void>(candidatePath(slug), { method: "DELETE" });
}
