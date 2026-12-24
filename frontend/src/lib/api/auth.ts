import { apiFetch } from "./client";
import { browserApiUrl } from "./config";

/** GET /auth/me (API_CONTRACT.md). */
export type MeResponse = {
  id: string;
  /** A developer has github_login, a recruiter has yandex_login (ADR-0036). */
  kind: "DEVELOPER" | "RECRUITER";
  github_login: string | null;
  yandex_login: string | null;
  email: string | null;
  profile_slug: string | null;
  /** The current version of the terms of use is accepted (ADR-0030). */
  terms_accepted: boolean;
};

export function getMe(init: { signal?: AbortSignal } = {}): Promise<MeResponse> {
  return apiFetch<MeResponse>("/auth/me", { signal: init.signal });
}

/**
 * POST /auth/me/terms with the version that was shown: 204. Another version than the
 * current one is 409 CONSENT_VERSION_OUTDATED.
 */
export function acceptTerms(version: string): Promise<void> {
  return apiFetch<void>("/auth/me/terms", { method: "POST", json: { version } });
}

/** POST /auth/logout: 204 on success, also without a session. */
export function logout(): Promise<void> {
  return apiFetch<void>("/auth/logout", { method: "POST" });
}

/** DELETE /auth/me: 204, the account and everything it owns are gone (ADR-0028). */
export function deleteAccount(): Promise<void> {
  return apiFetch<void>("/auth/me", { method: "DELETE" });
}

/** Sign-in starts with a full-page navigation to this address, not a fetch (ADR-014). */
export function githubLoginUrl(): string {
  return browserApiUrl("/auth/github/login");
}
