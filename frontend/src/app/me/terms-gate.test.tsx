import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { updateProfile, type AccountKind } from "@/lib/api";

import { TermsGate } from "./terms-gate";

const { replace, router } = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, router: { replace } };
});

vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ME = "GET /auth/me";
const PROFILE = "GET /profile";
const ACCEPT = "POST /auth/me/terms";
const UNPUBLISH = "POST /profile/unpublish";

const fetchMock = vi.fn<typeof fetch>();
/** The answer per request; a test replaces the ones it is about. */
let answers: Record<string, () => Response | Promise<Response>>;

const me = (accepted: boolean) => () =>
  Response.json({
    id: "u",
    kind: "DEVELOPER",
    github_login: "ann-gh",
    yandex_login: null,
    email: null,
    profile_slug: "ann",
    terms_accepted: accepted,
  });

const recruiter = (accepted: boolean) => () =>
  Response.json({
    id: "r",
    kind: "RECRUITER",
    github_login: null,
    yandex_login: "anna.hr",
    email: null,
    profile_slug: null,
    terms_accepted: accepted,
  });

const profile = (status: "PRIVATE" | "PUBLISHED") => () =>
  Response.json({
    slug: "ann",
    status,
    display_name: "Ann",
    headline: "Dev",
    bio: null,
    location: null,
    avatar_url: null,
    github_login: "ann-gh",
    contacts: [],
  });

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
  answers = { [ME]: me(false), [PROFILE]: profile("PRIVATE"), [ACCEPT]: noContent };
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

function renderGate(kind: AccountKind = "DEVELOPER") {
  render(
    <TermsGate kind={kind} version="1" text={<p>Текст версии 1</p>}>
      <p>Страница кабинета</p>
    </TermsGate>,
  );
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const findAccept = () => screen.findByRole("button", { name: "Принимаю соглашение" });
const page = () => screen.queryByText("Страница кабинета");
const panel = () => within(screen.getByRole("region", { name: "Соглашение" }));

describe("before the answer", () => {
  test("shows «Загрузка…» and not the page", () => {
    answers[ME] = () => new Promise(() => {});
    renderGate();

    expect(screen.getByRole("status").textContent).toBe("Загрузка…");
    expect(page()).toBeNull();
  });

  test("accepted terms open the page with one request", async () => {
    answers[ME] = me(true);
    renderGate();

    expect(await screen.findByText("Страница кабинета")).toBeTruthy();
    expect(requests()).toEqual([ME]);
  });

  test("401 leaves for /login", async () => {
    answers[ME] = failure(401, "UNAUTHORIZED");
    renderGate();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(page()).toBeNull();
  });

  test.each([ME, PROFILE])("a failed %s shows the error and «Повторить» asks again", async (key) => {
    const good = answers[key];
    answers[key] = failure(500, "INTERNAL_ERROR");
    renderGate();

    expect((await screen.findByRole("alert")).textContent).toContain("Код запроса: r-7");
    expect(page()).toBeNull();
    answers[key] = good;
    fireEvent.click(button("Повторить"));
    expect(await findAccept()).toBeTruthy();
  });
});

describe("the first sign-in", () => {
  test("shows the text, the version and the ways to leave instead of the page", async () => {
    renderGate();
    await findAccept();

    expect(page()).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Кабинет" })).toBeNull();
    expect(screen.getByText("Пользовательское соглашение · версия 1")).toBeTruthy();
    expect(screen.getByText(/^Прежде чем заполнять профиль/)).toBeTruthy();
    expect(screen.getByText(/^Вы вошли как разработчик, через GitHub/)).toBeTruthy();
    const text = screen.getByRole("region", { name: "Текст соглашения" });
    expect(text.textContent).toBe("Текст версии 1");
    expect(text.tabIndex).toBe(0);
    const link = screen.getByRole("link", { name: /Открыть соглашение отдельной страницей/ });
    expect(link.getAttribute("href")).toBe("/terms");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(panel().getByRole("button", { name: "Выйти" })).toBeTruthy();
    expect(button("Удалить аккаунт")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Отозвать/ })).toBeNull();
  });

  test("accepting sends the shown version once and opens the page", async () => {
    let finish: (response: Response) => void = () => {};
    answers[ACCEPT] = () => new Promise((resolve) => (finish = resolve));
    renderGate();
    const accept = await findAccept();

    fireEvent.click(accept);
    fireEvent.click(accept);

    expect(button("Принимаем…").disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Принимаем…");
    expect(button("Удалить аккаунт").disabled).toBe(true);
    expect((panel().getByRole("button", { name: "Выйти" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(noContent()));

    expect(page()).not.toBeNull();
    expect(requests()).toEqual([ME, PROFILE, ACCEPT]);
    expect(fetchMock.mock.calls[2][1]?.body).toBe('{"version":"1"}');
  });

  test("409 asks to reload the page and accepts nothing more", async () => {
    answers[ACCEPT] = failure(409, "CONSENT_VERSION_OUTDATED");
    renderGate();
    fireEvent.click(await findAccept());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Соглашение обновилось");
    expect(within(alert).getByRole("button", { name: "Обновить страницу" })).toBeTruthy();
    expect(button("Принимаю соглашение").disabled).toBe(true);
  });

  test("a network error leaves the button for another try", async () => {
    answers[ACCEPT] = () => Promise.reject(new TypeError("Failed to fetch"));
    renderGate();
    fireEvent.click(await findAccept());

    expect((await screen.findByRole("alert")).textContent).toBe("Не удалось связаться с сервером.");
    answers[ACCEPT] = noContent;
    fireEvent.click(button("Принимаю соглашение"));
    expect(await screen.findByText("Страница кабинета")).toBeTruthy();
  });

  test("401 on accepting leaves for /login", async () => {
    answers[ACCEPT] = failure(401, "UNAUTHORIZED");
    renderGate();
    fireEvent.click(await findAccept());

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });
});

describe("the two kinds of account", () => {
  test.each([
    ["RECRUITER", "DEVELOPER", recruiter, "/recruiter"],
    ["DEVELOPER", "RECRUITER", me, "/me"],
  ] as const)("a %s on the pages of a %s goes home", async (_own, pages, answer, home) => {
    for (const accepted of [true, false]) {
      replace.mockReset();
      fetchMock.mockClear();
      answers[ME] = answer(accepted);
      renderGate(pages);

      await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
      expect(page()).toBeNull();
      expect(requests()).toEqual([ME]);
      cleanup();
    }
  });

  test("a recruiter accepts the terms without a profile", async () => {
    answers[ME] = recruiter(false);
    renderGate("RECRUITER");
    const accept = await findAccept();

    expect(screen.getByText(/^Прежде чем сохранять кандидатов/)).toBeTruthy();
    expect(screen.getByText(/^Вы вошли как рекрутер, через Яндекс ID/)).toBeTruthy();
    expect(screen.getByText("anna.hr")).toBeTruthy();
    expect(screen.getByText("Источник: Яндекс ID")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Отозвать/ })).toBeNull();
    fireEvent.click(accept);

    expect(await screen.findByText("Страница кабинета")).toBeTruthy();
    expect(requests()).toEqual([ME, ACCEPT]);
  });
});

describe("leaving without the terms", () => {
  test("signs out", async () => {
    answers["POST /auth/logout"] = noContent;
    renderGate();
    await findAccept();
    fireEvent.click(panel().getByRole("button", { name: "Выйти" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(requests()).not.toContain(ACCEPT);
  });

  test("deletes the account through the same dialog", async () => {
    answers["DELETE /auth/me"] = noContent;
    renderGate();
    await findAccept();
    fireEvent.click(button("Удалить аккаунт"));
    const dialog = await screen.findByRole("alertdialog", { name: "Удалить аккаунт?" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "ann-gh" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить навсегда" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(requests()).toEqual([ME, PROFILE, "DELETE /auth/me"]);
  });
});

describe("a new version for a published profile", () => {
  beforeEach(() => {
    answers[PROFILE] = profile("PUBLISHED");
    answers[UNPUBLISH] = profile("PRIVATE");
  });

  async function openRevoke() {
    renderGate();
    await findAccept();
    fireEvent.click(button("Отозвать согласие и скрыть профиль"));
    return screen.findByRole("alertdialog", { name: "Отозвать согласие?" });
  }

  test("says the terms changed and the page stays", async () => {
    renderGate();
    await findAccept();

    expect(screen.getByText(/^Мы изменили пользовательское соглашение/)).toBeTruthy();
    expect(screen.queryByText(/^Вы вошли как/)).toBeNull();
    expect(screen.getByText(/^Опубликованный профиль остаётся на странице/)).toBeTruthy();
    expect(screen.getByText(/можно скрыть профиль, выйти или удалить аккаунт/)).toBeTruthy();
  });

  test("the withdrawal hides the profile and stays on the terms", async () => {
    const dialog = await openRevoke();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Отмена" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Отозвать и скрыть" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(requests()).toEqual([ME, PROFILE, UNPUBLISH]);
    expect(screen.queryByRole("button", { name: /Отозвать/ })).toBeNull();
    expect(screen.queryByText(/^Опубликованный профиль остаётся/)).toBeNull();
    expect(screen.getByText(/^Мы изменили пользовательское соглашение/)).toBeTruthy();
    expect(button("Принимаю соглашение").disabled).toBe(false);
  });

  test("a failed withdrawal stays in the dialog", async () => {
    answers[UNPUBLISH] = failure(500, "INTERNAL_ERROR");
    const dialog = await openRevoke();
    fireEvent.click(within(dialog).getByRole("button", { name: "Отозвать и скрыть" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain("Код запроса: r-7");
    fireEvent.click(within(dialog).getByRole("button", { name: "Отмена" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});

describe("403 TERMS_NOT_ACCEPTED in the open cabinet", () => {
  beforeEach(() => {
    answers[ME] = me(true);
    answers["PATCH /profile"] = failure(403, "TERMS_NOT_ACCEPTED");
  });

  async function changeSomething() {
    renderGate();
    await screen.findByText("Страница кабинета");
    await act(async () => {
      await expect(updateProfile({ bio: "x" })).rejects.toMatchObject({ status: 403 });
    });
  }

  test("asks /auth/me again and shows the new version, also for a draft", async () => {
    answers["PATCH /profile"] = () => {
      answers[ME] = me(false);
      return failure(403, "TERMS_NOT_ACCEPTED")();
    };
    await changeSomething();

    expect(await findAccept()).toBeTruthy();
    expect(page()).toBeNull();
    expect(screen.getByText(/^Мы изменили пользовательское соглашение/)).toBeTruthy();
    expect(requests()).toEqual([ME, "PATCH /profile", ME, PROFILE]);
  });

  test("keeps the page when /auth/me cannot be read", async () => {
    answers["PATCH /profile"] = () => {
      answers[ME] = failure(500, "INTERNAL_ERROR");
      return failure(403, "TERMS_NOT_ACCEPTED")();
    };
    await changeSomething();

    await waitFor(() => expect(requests()).toEqual([ME, "PATCH /profile", ME]));
    expect(page()).not.toBeNull();
  });

  test("another 403 asks nothing", async () => {
    answers["PATCH /profile"] = failure(403, "FORBIDDEN");
    await changeSomething();

    expect(requests()).toEqual([ME, "PATCH /profile"]);
  });
});
