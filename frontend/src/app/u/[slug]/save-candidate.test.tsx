import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { SaveCandidate } from "./save-candidate";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const failure = (status: number, code: string) =>
  Response.json({ error: { code, message: code, details: {}, request_id: "r-7" } }, { status });
const noContent = () => new Response(null, { status: 204 });

async function renderButton(saved: boolean) {
  fetchMock.mockResolvedValueOnce(Response.json({ saved }));
  render(<SaveCandidate slug="ann" />);
  return screen.findByRole("button");
}

describe("the first read", () => {
  test.each([
    ["401", () => Promise.resolve(failure(401, "UNAUTHORIZED"))],
    ["403", () => Promise.resolve(failure(403, "ACCOUNT_KIND_NOT_ALLOWED"))],
    ["404", () => Promise.resolve(failure(404, "NOT_FOUND"))],
    ["500", () => Promise.resolve(failure(500, "INTERNAL_ERROR"))],
    ["a wrong body", () => Promise.resolve(Response.json({ saved: "yes" }))],
    ["no network", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("%s shows nothing", async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    const { container } = render(<SaveCandidate slug="ann" />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/v1/saved-candidates/ann");
    expect(container.innerHTML).toBe("");
  });
});

describe("a click", () => {
  test("saves once, then the same button removes", async () => {
    const button = await renderButton(false);
    expect(button.textContent).toBe("Сохранить");
    expect(screen.queryByRole("link")).toBeNull();
    button.focus();

    let finish: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.textContent).toBe("Сохраняем…");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await act(async () => finish(noContent()));

    expect(button.textContent).toBe("Убрать из сохранённых");
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole("status").textContent).toBe("Профиль сохранён");
    expect(screen.getByRole("link", { name: "В сохранённых" }).getAttribute("href")).toBe(
      "/recruiter",
    );

    fetchMock.mockResolvedValueOnce(noContent());
    fireEvent.click(button);
    await waitFor(() => expect(button.textContent).toBe("Сохранить"));
    expect(screen.getByRole("status").textContent).toBe("Профиль убран из сохранённых");
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual([
      undefined,
      "PUT",
      "DELETE",
    ]);
  });

  test.each([
    [403, "TERMS_NOT_ACCEPTED", "Сначала примите соглашение", "/recruiter"],
    [401, "UNAUTHORIZED", "Сеанс закончился", "/login"],
    [404, "NOT_FOUND", "Этот профиль больше нельзя сохранить", null],
  ])("%i %s replaces the button and takes the focus", async (status, code, title, href) => {
    const button = await renderButton(false);
    fetchMock.mockResolvedValueOnce(failure(status, code));
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(title);
    expect(document.activeElement).toBe(alert);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")?.getAttribute("href") ?? null).toBe(href);
  });

  test("no network keeps the button for another try", async () => {
    const button = await renderButton(true);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(button);

    expect((await screen.findByRole("alert")).textContent).toBe("Не удалось связаться с сервером.");
    expect(button.textContent).toBe("Убрать из сохранённых");
    fetchMock.mockResolvedValueOnce(noContent());
    fireEvent.click(button);
    await waitFor(() => expect(button.textContent).toBe("Сохранить"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
