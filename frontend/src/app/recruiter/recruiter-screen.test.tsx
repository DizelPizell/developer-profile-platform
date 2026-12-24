import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { parsePage } from "@/app/me/repositories/page-param";
import { TermsGate } from "@/app/me/terms-gate";
import { SAVED_PAGE_MAX } from "@/lib/api";

import { RecruiterScreen } from "./recruiter-screen";

const { replace, router } = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, router: { replace } };
});

vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ME = "GET /auth/me";
const LIST = "GET /saved-candidates?page=1";

const fetchMock = vi.fn<typeof fetch>();
let answers: Record<string, () => Response | Promise<Response>>;

const me = (accepted: boolean) => () =>
  Response.json({
    id: "r",
    kind: "RECRUITER",
    github_login: null,
    yandex_login: "anna.hr",
    email: null,
    profile_slug: null,
    terms_accepted: accepted,
  });

const ANN = {
  slug: "ann",
  display_name: "Ann",
  headline: "Backend",
  avatar_url: null,
  location: "Berlin",
  projects: [{ id: "p1", title: "Shop", technologies: ["A", "B", "C", "D", "E", "F", "G", "H"] }],
};
const MIRA = { ...ANN, slug: "mira", display_name: "Mira", location: null, projects: [] };

const list = (items: object[], next: number | null = null) => () =>
  Response.json({ items, next_page: next });
const noContent = () => new Response(null, { status: 204 });
const failure = (status: number, code: string) => () =>
  Response.json({ error: { code, message: code, details: {}, request_id: "r-7" } }, { status });

const requests = () =>
  fetchMock.mock.calls.map(
    ([url, init]) => `${init?.method ?? "GET"} ${String(url).replace("http://api.test/api/v1", "")}`,
  );

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
  answers = { [ME]: me(true), [LIST]: list([ANN, MIRA]) };
  fetchMock.mockImplementation(async (url, init) => {
    const key = `${init?.method ?? "GET"} ${String(url).replace("http://api.test/api/v1", "")}`;
    return answers[key]();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  replace.mockReset();
});

function renderScreen(page = 1) {
  render(
    <TermsGate kind="RECRUITER" version="2" text={<p>Текст</p>}>
      <RecruiterScreen page={page} />
    </TermsGate>,
  );
}

const removeButton = (name: string) =>
  screen.getByRole("button", { name: `Убрать из сохранённых: ${name}` }) as HTMLButtonElement;
const findCards = () => screen.findByRole("list", { name: "Сохранённые кандидаты" });
const card = (name: string) =>
  screen.getByRole("heading", { level: 2, name }).closest("li") as HTMLElement;

describe("the list", () => {
  test("shows the catalog's cards with the technologies as text", async () => {
    renderScreen();
    await findCards();

    expect(screen.getByText("anna.hr")).toBeTruthy();
    const ann = within(card("Ann"));
    expect(ann.getByRole("link", { name: "Ann" }).getAttribute("href")).toBe("/u/ann");
    expect(ann.getByRole("link", { name: "Shop" }).getAttribute("href")).toBe("/u/ann/projects/p1");
    expect(ann.getByText("F")).toBeTruthy();
    expect(ann.queryByText("G")).toBeNull();
    expect(ann.getByText("ещё 2")).toBeTruthy();
    expect(ann.queryByRole("link", { name: "A" })).toBeNull();
    expect(screen.getByText("Страница 1")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "‹ Назад" })).toBeNull();
    expect(requests()).toEqual([ME, LIST]);
  });

  test("a card without projects has no project list and no note", async () => {
    renderScreen();
    await findCards();
    expect(within(card("Mira")).queryByRole("list")).toBeNull();
  });

  test("unknown fields of the answer are not shown", async () => {
    answers[LIST] = list([{ ...ANN, email: "ann@example.com", score: 97 }]);
    renderScreen();
    await findCards();
    expect(document.body.innerHTML).not.toMatch(/ann@example\.com|97/);
  });

  test("links the pages by address", async () => {
    answers["GET /saved-candidates?page=2"] = list([ANN], 3);
    renderScreen(2);
    await findCards();

    const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("‹ Назад")).toBe("/recruiter");
    expect(href("Дальше ›")).toBe("/recruiter?page=3");
  });

  test("empty pages: the first leads to the catalog, a later one to the first", async () => {
    answers[LIST] = list([]);
    renderScreen();
    expect(await screen.findByText("В списке никого нет")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Открыть каталог" }).getAttribute("href")).toBe(
      "/developers",
    );
  });

  test("an empty later page", async () => {
    answers["GET /saved-candidates?page=2"] = list([]);
    renderScreen(2);
    expect(await screen.findByText("На этой странице никого нет")).toBeTruthy();
    expect(screen.getByRole("link", { name: "К первой странице" }).getAttribute("href")).toBe(
      "/recruiter",
    );
  });

  test("a failed read keeps the rest of the screen; «Повторить» reads again", async () => {
    answers[LIST] = failure(500, "INTERNAL_ERROR");
    renderScreen();

    expect((await screen.findByRole("alert")).textContent).toContain("Код запроса: r-7");
    expect(screen.getByRole("button", { name: "Выйти" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Удалить аккаунт" })).toBeTruthy();
    answers[LIST] = list([ANN]);
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await findCards()).toBeTruthy();
  });

  test("401 leaves for /login", async () => {
    answers[LIST] = failure(401, "UNAUTHORIZED");
    renderScreen();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });
});

describe("«Убрать»", () => {
  test("removes once, reads the page again and moves the focus to the title", async () => {
    let finish: (response: Response) => void = () => {};
    answers["DELETE /saved-candidates/ann"] = () => new Promise((resolve) => (finish = resolve));
    renderScreen();
    await findCards();

    const button = removeButton("Ann");
    fireEvent.click(button);
    fireEvent.click(button);
    expect((screen.getByRole("button", { name: "Убираем…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(removeButton("Mira").disabled).toBe(true);
    answers[LIST] = list([MIRA]);
    finish(noContent());

    expect(await screen.findByText("Убрано из сохранённых: Ann")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    await findCards();
    expect(screen.queryByRole("heading", { name: "Ann" })).toBeNull();
    expect(removeButton("Mira").disabled).toBe(false);
    expect(requests()).toEqual([ME, LIST, "DELETE /saved-candidates/ann", LIST]);
  });

  test("a failure stays in its card", async () => {
    answers["DELETE /saved-candidates/ann"] = () => Promise.reject(new TypeError("Failed to fetch"));
    renderScreen();
    await findCards();
    fireEvent.click(removeButton("Ann"));

    expect((await within(card("Ann")).findByRole("alert")).textContent).toBe(
      "Не удалось связаться с сервером.",
    );
    expect(within(card("Mira")).queryByRole("alert")).toBeNull();
    expect(removeButton("Ann").disabled).toBe(false);
  });

  test("401 leaves for /login", async () => {
    answers["DELETE /saved-candidates/ann"] = failure(401, "UNAUTHORIZED");
    renderScreen();
    await findCards();
    fireEvent.click(removeButton("Ann"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  test("403 TERMS_NOT_ACCEPTED opens the terms", async () => {
    answers["DELETE /saved-candidates/ann"] = () => {
      answers[ME] = me(false);
      return failure(403, "TERMS_NOT_ACCEPTED")();
    };
    renderScreen();
    await findCards();
    fireEvent.click(removeButton("Ann"));

    expect(await screen.findByRole("button", { name: "Принимаю соглашение" })).toBeTruthy();
    expect(screen.getByText(/^Мы изменили пользовательское соглашение/)).toBeTruthy();
  });
});

test.each([
  ["2", 2],
  ["100000", 100_000],
  ["100001", 1],
  ["0", 1],
  ["-1", 1],
  ["02", 1],
  ["x", 1],
  [undefined, 1],
  [["2", "3"], 1],
])("?page=%j is page %i", (value, expected) => {
  expect(parsePage(value, SAVED_PAGE_MAX)).toBe(expected);
});
