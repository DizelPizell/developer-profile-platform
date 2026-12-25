import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";

import { test as base, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

import { DISTRIBUTION_VERSION, TERMS_VERSION } from "../src/legal/versions";

export { expect } from "@playwright/test";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
// The backend's SESSION_COOKIE_NAME; .env.example sets this one.
const COOKIE = process.env.SESSION_COOKIE_NAME ?? "developer_session";
// Every state-changing request carries the frontend's Origin (ADR-013).
export const ORIGIN = { Origin: "http://localhost:3000" };

export type E2EUser = { login: string; slug: string };

/** Signs a fresh user in through `app.identity.e2e_session` (ADR-0033). */
async function signIn(context: BrowserContext, ...flags: string[]): Promise<E2EUser> {
  const login = `e2e-${randomInt(1e9)}`;
  const out = execFileSync(
    "docker",
    ["compose", "exec", "-T", "backend", "python", "-m", "app.identity.e2e_session",
      ...flags, String(randomInt(9e8, 2e9)), login],
    { encoding: "utf8" },
  );
  const { token, slug } = JSON.parse(out) as { token: string; slug: string };
  await context.addCookies([
    { name: COOKIE, value: token, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
  ]);
  return { login, slug };
}

/** 401 when the test deleted the account itself. */
const deleteAccount = (context: BrowserContext) =>
  context.request.delete(`${API}/api/v1/auth/me`, { headers: ORIGIN });

/** Fresh users, deleted after the test: a developer in `page`, a recruiter in a page of their own. */
export const test = base.extend<{ user: E2EUser; recruiterPage: Page }>({
  user: async ({ context }, provide) => {
    await provide(await signIn(context));
    await deleteAccount(context);
  },
  recruiterPage: async ({ browser }, provide) => {
    const context = await browser.newContext();
    await signIn(context, "--recruiter");
    await provide(await context.newPage());
    await deleteAccount(context);
    await context.close();
  },
});

export async function acceptTerms(request: APIRequestContext): Promise<void> {
  const res = await request.post(`${API}/api/v1/auth/me/terms`, {
    headers: ORIGIN,
    data: { version: TERMS_VERSION },
  });
  if (res.status() !== 204) throw new Error(`terms: ${res.status()} ${await res.text()}`);
}

async function call(request: APIRequestContext, method: string, path: string, data?: object) {
  const res = await request.fetch(`${API}/api/v1${path}`, { method, headers: ORIGIN, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.status() === 204 ? null : await res.json();
}

/** Terms accepted, name and headline set, published with the required categories and these. */
export async function publishProfile(
  request: APIRequestContext,
  extra: string[] = [],
  name = "Ada E2E",
) {
  await acceptTerms(request);
  await call(request, "PATCH", "/profile", { display_name: name, headline: "Разработчик для e2e" });
  await call(request, "POST", "/profile/publish", {
    version: DISTRIBUTION_VERSION,
    categories: ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", ...extra],
    restrictions: { mode: "NONE" },
  });
}

/** A PUBLISHED + PUBLIC project with every field required for publishing; returns its id. */
export async function publishedProject(request: APIRequestContext, title: string): Promise<string> {
  const { id } = await call(request, "POST", "/projects", {
    title,
    summary: "Коротко",
    role: "Бэкенд",
    contribution: "Всё",
    technologies: ["Python"],
  });
  await call(request, "POST", `/projects/${id}/publish`);
  return id;
}

export async function feature(request: APIRequestContext, id: string) {
  return request.post(`${API}/api/v1/projects/${id}/showcase`, { headers: ORIGIN });
}
