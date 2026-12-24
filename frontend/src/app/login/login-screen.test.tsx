import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LoginScreen } from "./login-screen";

const navigation = vi.hoisted(() => {
  const replace = vi.fn();
  // Stable like the real router: a new object per render would re-run effects.
  return { replace, router: { replace }, query: "" };
});

vi.mock("next/navigation", () => ({
  useRouter: () => navigation.router,
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

const fetchMock = vi.fn<typeof fetch>();
const LOGIN_URL = "http://api.test/api/v1/auth/github/login";
const YANDEX_URL = "http://api.test/api/v1/auth/yandex/login";

function unauthorized() {
  return Response.json(
    { error: { code: "UNAUTHORIZED", message: "Authentication required", details: {}, request_id: "r" } },
    { status: 401 },
  );
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(unauthorized());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  navigation.replace.mockReset();
  navigation.query = "";
});

async function renderSignedOut(query = "") {
  navigation.query = query;
  render(<LoginScreen />);
  return screen.findByRole("link", { name: "Войти через GitHub" });
}

const yandexLink = () => screen.getByRole("link", { name: "Войти через Яндекс ID" });

describe("sign-in buttons", () => {
  test("are disabled while the session is being checked", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<LoginScreen />);

    for (const name of ["Войти через GitHub", "Войти через Яндекс ID"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
  });

  test("without a session link to the API sign-in endpoints, each under its kind", async () => {
    const link = await renderSignedOut();

    expect(link.getAttribute("href")).toBe(LOGIN_URL);
    expect(yandexLink().getAttribute("href")).toBe(YANDEX_URL);
    expect(screen.getByRole("region", { name: "Я разработчик" }).contains(link)).toBe(true);
    expect(screen.getByRole("region", { name: "Я рекрутер" }).contains(yandexLink())).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/v1/auth/me");
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  test.each([
    ["DEVELOPER", "/me"],
    ["RECRUITER", "/recruiter"],
  ])("with a session of a %s redirects to %s", async (kind, home) => {
    fetchMock.mockResolvedValue(Response.json({ id: "1", kind }));
    render(<LoginScreen />);

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(home));
  });

  test("an unreachable API keeps the button active and says so", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const link = await renderSignedOut();

    expect(link.getAttribute("href")).toBe(LOGIN_URL);
    expect(screen.getByRole("alert").textContent).toBe("Не удалось связаться с сервером.");
  });
});

test("each way names the data that is read (DESIGN.md)", async () => {
  await renderSignedOut();
  const developer = screen.getByRole("region", { name: "Я разработчик" });
  expect(developer.textContent).toContain(
    "Читаем только публичные данные GitHub: логин, аватар, email, если он открыт, и " +
      "репозитории, которые вы привяжете к проектам. Доступа к приватным репозиториям нет.",
  );
  expect(screen.getByRole("region", { name: "Я рекрутер" }).textContent).toContain(
    "Читаем только идентификатор и логин Яндекса.",
  );
  const note = screen.getByText(/^Подробнее — в/);
  expect(within(note).getByRole("link", { name: "политике данных" }).getAttribute("href")).toBe(
    "/privacy",
  );
  expect(screen.queryByText(/Доступа к вашим репозиториям нет/)).toBeNull();
});

describe("?error=", () => {
  test("no parameter, no error block", async () => {
    await renderSignedOut();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test.each([
    ["ACCESS_DENIED", "Вход отменён. Попробуйте ещё раз."],
    ["INVALID_STATE", "Сеанс входа устарел или был прерван. Начните вход заново."],
    ["MISSING_CODE", "Код входа не получен. Начните вход заново."],
    ["OAUTH_CODE_INVALID", "Код входа истёк или уже использован. Начните вход заново."],
    ["GITHUB_UNAVAILABLE", "GitHub сейчас недоступен. Попробуйте позже."],
    ["YANDEX_UNAVAILABLE", "Яндекс ID сейчас недоступен. Попробуйте позже."],
    ["RATE_LIMITED", "Слишком много попыток входа. Подождите минуту и попробуйте снова."],
    ["INTERNAL_ERROR", "Что-то пошло не так на нашей стороне. Попробуйте позже."],
  ])("%s shows its text and keeps the buttons active", async (code, text) => {
    const link = await renderSignedOut(`error=${code}`);

    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(link.getAttribute("href")).toBe(LOGIN_URL);
    expect(yandexLink().getAttribute("href")).toBe(YANDEX_URL);
  });

  test.each(["SOMETHING_ELSE", "<b>injected</b>", "toString", ""])(
    "unknown value %j shows the neutral text and never the value",
    async (value) => {
      await renderSignedOut(`error=${encodeURIComponent(value)}`);

      expect(screen.getByRole("alert").textContent).toBe("Не удалось войти. Попробуйте ещё раз.");
      if (value) {
        expect(document.body.textContent).not.toContain(value);
        expect(document.body.innerHTML).not.toContain(value);
      }
    },
  );
});
