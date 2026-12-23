import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { CabinetScreen } from "./cabinet-screen";

const { replace, router } = vi.hoisted(() => {
  const replace = vi.fn();
  // Stable like the real router: a new object per render would re-run effects.
  return { replace, router: { replace } };
});

vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();

type Contact = { type: string; value: string; label: string | null; url: string };

type Distribution = {
  version: string;
  categories: string[];
  restrictions: Record<string, unknown>;
  granted_at: string;
};

type Profile = {
  slug: string;
  status: "PRIVATE" | "PUBLISHED";
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  location: string | null;
  avatar_url: string | null;
  github_login: string;
  contacts: Contact[];
  distribution: Distribution | null;
};

const PROFILE: Profile = {
  slug: "ann",
  status: "PRIVATE",
  display_name: "Ann",
  headline: null,
  bio: null,
  location: "Berlin",
  avatar_url: null,
  github_login: "ann-gh",
  contacts: [],
  distribution: null,
};

const ALL_CATEGORIES = [
  "DISPLAY_NAME",
  "HEADLINE",
  "GITHUB_LOGIN",
  "AVATAR",
  "BIO",
  "LOCATION",
  "LINKS",
  "EMAIL",
  "PHONE",
  "PROJECTS",
  "CATALOG",
];

const CONSENT: Distribution = {
  version: "1",
  categories: ALL_CATEGORIES,
  restrictions: { mode: "NONE" },
  granted_at: "2026-12-05T12:00:00Z",
};

const PUBLISHED = { status: "PUBLISHED", headline: "Backend", distribution: CONSENT } as const;

function apiError(status: number, code: string, requestId: string, details = {}) {
  return Response.json({ error: { code, message: code, details, request_id: requestId } }, { status });
}

/** A fetch result the test resolves later. */
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  replace.mockReset();
});

function renderScreen() {
  render(<CabinetScreen consentVersion="1" consentText={<p>Текст версии 1</p>} />);
}

async function renderCabinet(profile: Partial<Profile> = {}) {
  fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...profile }));
  renderScreen();
  await screen.findByRole("form", { name: "Профиль" });
}

const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const lastRequest = () => fetchMock.mock.calls.at(-1)!;

describe("loading", () => {
  test("shows loading while GET /profile is in flight", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderScreen();

    expect(screen.getByRole("status").textContent).toBe("Загрузка…");
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/v1/profile");
  });

  test("200 shows the header, the status and the stored values", async () => {
    await renderCabinet();

    expect(screen.getByText("@ann-gh")).toBeTruthy();
    expect(screen.getByText("Источник: GitHub")).toBeTruthy();
    expect(screen.getByText("Черновик · PRIVATE")).toBeTruthy();
    expect(field("Отображаемое имя").value).toBe("Ann");
    expect(field("Заголовок").value).toBe("");
    expect(field("Локация").value).toBe("Berlin");
    expect(field("О себе").value).toBe("");
  });

  test("401 redirects to /login", async () => {
    fetchMock.mockResolvedValue(apiError(401, "UNAUTHORIZED", "r-1"));
    renderScreen();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a network error offers a retry that loads again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderScreen();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Не удалось связаться с сервером.",
    );

    fetchMock.mockResolvedValueOnce(Response.json(PROFILE));
    fireEvent.click(button("Повторить"));

    await screen.findByRole("form", { name: "Профиль" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("another API error shows the generic text with the request id", async () => {
    fetchMock.mockResolvedValue(apiError(500, "INTERNAL_ERROR", "r-500"));
    renderScreen();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Что-то пошло не так. Попробуйте ещё раз.");
    expect(alert.textContent).toContain("Код запроса: r-500");
    expect(button("Повторить")).toBeTruthy();
  });
});

describe("form", () => {
  test("fields carry the API limits and counters", async () => {
    await renderCabinet();

    expect(field("Отображаемое имя").maxLength).toBe(100);
    expect(field("Заголовок").maxLength).toBe(160);
    expect(field("Локация").maxLength).toBe(100);
    expect(field("О себе").maxLength).toBe(2000);
    expect(field("О себе").tagName).toBe("TEXTAREA");
    expect(document.getElementById("profile-display_name-count")?.textContent).toBe("3 / 100");
    expect(document.getElementById("profile-headline-count")?.textContent).toBe("0 / 160");

    type("Заголовок", "Backend");

    expect(document.getElementById("profile-headline-count")?.textContent).toBe("7 / 160");
  });

  test("«Сохранить» is enabled only while something changed", async () => {
    await renderCabinet();
    expect(button("Сохранить").disabled).toBe(true);

    type("Отображаемое имя", "Anna");
    expect(button("Сохранить").disabled).toBe(false);

    type("Отображаемое имя", "Ann");
    expect(button("Сохранить").disabled).toBe(true);
  });

  test("PATCH sends only the changed fields; the form then shows the response", async () => {
    await renderCabinet();
    type("Заголовок", "  Backend  ");
    type("Локация", "");
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...PROFILE, headline: "Backend", location: null }),
    );

    fireEvent.click(button("Сохранить"));

    expect(await screen.findByText("Сохранено")).toBeTruthy();
    const [url, init] = lastRequest();
    expect(url).toBe("http://api.test/api/v1/profile");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(init?.body as string)).toEqual({ headline: "  Backend  ", location: null });
    expect(field("Заголовок").value).toBe("Backend");
    expect(field("Локация").value).toBe("");
    expect(button("Сохранить").disabled).toBe(true);
  });

  test("«Сохранить» is disabled during the request and a double click sends once", async () => {
    await renderCabinet();
    type("Отображаемое имя", "Anna");
    const response = deferred();
    fetchMock.mockReturnValueOnce(response.promise);

    fireEvent.click(button("Сохранить"));
    fireEvent.click(button("Сохранить"));
    fireEvent.submit(screen.getByRole("form", { name: "Профиль" }));

    expect(button("Сохранить").disabled).toBe(true);
    expect(button("Опубликовать").disabled).toBe(true);
    expect(field("Отображаемое имя").readOnly).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => response.resolve(Response.json({ ...PROFILE, display_name: "Anna" })));
    expect(field("Отображаемое имя").readOnly).toBe(false);
  });

  test("422 VALIDATION_ERROR is shown at the fields", async () => {
    await renderCabinet();
    type("Отображаемое имя", "Anna");
    type("О себе", "text");
    fetchMock.mockResolvedValueOnce(
      apiError(422, "VALIDATION_ERROR", "r-422", {
        fields: [
          { loc: ["body", "display_name"], type: "string_too_long" },
          { loc: ["body", "bio"], type: "control_characters" },
        ],
      }),
    );

    fireEvent.click(button("Сохранить"));

    await waitFor(() => expect(field("Отображаемое имя").getAttribute("aria-invalid")).toBe("true"));
    expect(document.getElementById("profile-display_name-error")?.textContent).toBe(
      "Не больше 100 символов.",
    );
    expect(document.getElementById("profile-bio-error")?.textContent).toBe(
      "Недопустимые символы.",
    );
    expect(field("Заголовок").getAttribute("aria-invalid")).toBeNull();
    expect(field("Отображаемое имя").value).toBe("Anna");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("another API error shows the generic text with the request id", async () => {
    await renderCabinet();
    type("Отображаемое имя", "Anna");
    fetchMock.mockResolvedValueOnce(apiError(500, "INTERNAL_ERROR", "r-save"));

    fireEvent.click(button("Сохранить"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Что-то пошло не так. Попробуйте ещё раз.");
    expect(alert.textContent).toContain("Код запроса: r-save");
  });

  test("a network error keeps the entered data", async () => {
    await renderCabinet();
    type("Отображаемое имя", "Anna");
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    fireEvent.click(button("Сохранить"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Не удалось связаться с сервером.",
    );
    expect(field("Отображаемое имя").value).toBe("Anna");
    expect(button("Сохранить").disabled).toBe(false);
  });

  test("PROFILE_INCOMPLETE on save of a published profile names the field", async () => {
    await renderCabinet(PUBLISHED);
    type("Отображаемое имя", "");
    fetchMock.mockResolvedValueOnce(
      apiError(422, "PROFILE_INCOMPLETE", "r-inc", { missing_fields: ["display_name"] }),
    );

    fireEvent.click(button("Сохранить"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Нельзя сохранить");
    expect(alert.textContent).toContain("Заполните обязательное поле: «Отображаемое имя».");
    expect(field("Отображаемое имя").getAttribute("aria-invalid")).toBe("true");
  });

  test("401 on save redirects to /login", async () => {
    await renderCabinet();
    type("Отображаемое имя", "Anna");
    fetchMock.mockResolvedValueOnce(apiError(401, "UNAUTHORIZED", "r-401"));

    fireEvent.click(button("Сохранить"));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });
});

describe("publication", () => {
  test("the address is plain text while PRIVATE", async () => {
    await renderCabinet();

    expect(screen.getByText("/u/ann").tagName).toBe("SPAN");
    expect(screen.queryByRole("link", { name: "/u/ann" })).toBeNull();
  });

  test("«Опубликовать» is disabled while the form has unsaved changes", async () => {
    await renderCabinet({ headline: "Backend" });
    expect(button("Опубликовать").disabled).toBe(false);

    type("Отображаемое имя", "Anna");

    expect(button("Опубликовать").disabled).toBe(true);
    expect(screen.getByText("Сохраните изменения, чтобы опубликовать профиль.")).toBeTruthy();
  });

  test("empty required fields are named without the dialog and without a request", async () => {
    await renderCabinet({ display_name: null });

    fireEvent.click(button("Опубликовать"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Нельзя опубликовать");
    expect(alert.textContent).toContain(
      "Заполните обязательные поля: «Отображаемое имя» и «Заголовок».",
    );
    expect(field("Отображаемое имя").getAttribute("aria-invalid")).toBe("true");
    expect(field("Заголовок").getAttribute("aria-invalid")).toBe("true");
    expect(field("Локация").getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a published profile has neither «Опубликовать» nor «Скрыть» in the form", async () => {
    await renderCabinet(PUBLISHED);

    expect(screen.queryByRole("button", { name: "Опубликовать" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Скрыть" })).toBeNull();
  });
});

describe("consent dialog", () => {
  const SUBMIT = "Дать согласие и опубликовать";
  const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
  const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
  const NONE = "Не устанавливаю ограничений";
  const SET = "Устанавливаю запреты или условия";
  const sent = () => JSON.parse(lastRequest()[1]?.body as string);
  const ticked = () =>
    (screen.getAllByRole("checkbox") as HTMLInputElement[])
      .filter((input) => input.checked)
      .map((input) => input.id.replace("consent-", ""));

  async function openPublish(profile: Partial<Profile> = {}) {
    await renderCabinet({ headline: "Backend", ...profile });
    fireEvent.click(button("Опубликовать"));
    await screen.findByRole("dialog", { name: "Публикация профиля" });
  }

  async function openChange(distribution: Distribution = CONSENT) {
    await renderCabinet({ ...PUBLISHED, distribution });
    fireEvent.click(
      within(screen.getByRole("region", { name: "Согласие на распространение" })).getByRole(
        "button",
        { name: "Изменить согласие" },
      ),
    );
    await screen.findByRole("dialog", { name: "Изменить согласие" });
  }

  test("nothing optional is chosen for the person", async () => {
    await openPublish();

    expect(screen.getByText("Текст версии 1")).toBeTruthy();
    expect(ticked()).toEqual(["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN"]);
    expect(box("Отображаемое имя").disabled).toBe(true);
    expect(box("Заголовок").disabled).toBe(true);
    expect(box("Логин GitHub").disabled).toBe(true);
    expect(box("Аватар").disabled).toBe(false);
    expect(radio(NONE).checked).toBe(false);
    expect(radio(SET).checked).toBe(false);
    expect(button(SUBMIT).disabled).toBe(true);
    expect(screen.getByText("Выберите условия распространения.")).toBeTruthy();
  });

  test("the notes say what is stored; «Отметить все заполненные» ticks that and projects", async () => {
    await openPublish({
      avatar_url: "/media/avatars/a/b.webp",
      contacts: [
        { type: "TELEGRAM", value: "ann_dev", label: null, url: "https://t.me/ann_dev" },
        { type: "OTHER", value: "https://a.example/", label: "Blog", url: "https://a.example/" },
      ],
    });
    const note = (category: string) =>
      document.getElementById(`consent-${category}-note`)?.textContent;
    expect(note("AVATAR")).toBe("копия аватара GitHub · есть");
    expect(note("BIO")).toBe("пусто");
    expect(note("LOCATION")).toBe("заполнено");
    expect(note("LINKS")).toBe("Telegram, LinkedIn, другие · заполнено: 2");
    expect(note("PHONE")).toBe("показывается по клику · пусто");

    fireEvent.click(button("Отметить все заполненные"));

    expect(ticked()).toEqual([
      "DISPLAY_NAME",
      "HEADLINE",
      "GITHUB_LOGIN",
      "AVATAR",
      "LOCATION",
      "LINKS",
      "PROJECTS",
    ]);
  });

  test("«Каталог» needs «Проекты», leaves with them and is never ticked for the person", async () => {
    await openPublish();
    const note = () => document.getElementById("consent-CATALOG-note")?.textContent;
    expect(box("Каталог").checked).toBe(false);
    expect(box("Каталог").disabled).toBe(true);
    expect(note()).toContain("Сначала отметьте «Проекты»");

    fireEvent.click(button("Отметить все заполненные"));
    expect(box("Проекты").checked).toBe(true);
    expect(box("Каталог").checked).toBe(false);
    expect(box("Каталог").disabled).toBe(false);
    expect(note()).not.toContain("Сначала отметьте");

    fireEvent.click(box("Каталог"));
    fireEvent.click(button("Отметить все заполненные"));
    expect(box("Каталог").checked).toBe(true);
    fireEvent.click(box("Проекты"));
    expect(box("Каталог").checked).toBe(false);
    expect(box("Каталог").disabled).toBe(true);

    fireEvent.click(box("Проекты"));
    expect(box("Каталог").checked).toBe(false);
    fireEvent.click(box("Каталог"));
    fireEvent.click(radio(NONE));
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...PUBLISHED }));
    fireEvent.click(button(SUBMIT));
    await screen.findByText("В сети · PUBLISHED");
    expect(sent().categories.slice(-2)).toEqual(["PROJECTS", "CATALOG"]);
  });

  test("publishes with the version and the choice; the cabinet shows the answer", async () => {
    await openPublish();
    fireEvent.click(box("Проекты"));
    fireEvent.click(box("О себе"));
    fireEvent.click(box("Локация"));
    fireEvent.click(box("Локация"));
    fireEvent.click(radio(NONE));
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...PUBLISHED }));

    fireEvent.click(button(SUBMIT));

    expect(await screen.findByText("В сети · PUBLISHED")).toBeTruthy();
    const [url, init] = lastRequest();
    expect(url).toBe("http://api.test/api/v1/profile/publish");
    expect(init?.method).toBe("POST");
    // In the order of the API, not of the clicks.
    expect(sent()).toEqual({
      version: "1",
      categories: ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "BIO", "PROJECTS"],
      restrictions: { mode: "NONE" },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "/u/ann" }).getAttribute("href")).toBe("/u/ann");
  });

  test("restrictions need at least one item and survive a switch", async () => {
    await openPublish();
    fireEvent.click(radio(SET));
    expect(button(SUBMIT).disabled).toBe(true);
    expect(screen.getByText("Выберите хотя бы один запрет или напишите условия.")).toBeTruthy();

    type("Свои условия", "   ");
    expect(button(SUBMIT).disabled).toBe(true);
    type("Свои условия", " Без рассылок ");
    expect(button(SUBMIT).disabled).toBe(false);

    fireEvent.click(radio(NONE));
    expect(screen.queryByRole("textbox", { name: "Свои условия" })).toBeNull();
    fireEvent.click(radio(SET));
    fireEvent.click(box("Запрещаю передачу третьим лицам"));
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...PUBLISHED }));
    fireEvent.click(button(SUBMIT));

    await screen.findByText("В сети · PUBLISHED");
    expect(sent().restrictions).toEqual({
      mode: "SET",
      no_transfer: true,
      no_processing: false,
      conditions: "Без рассылок",
    });
  });

  test("during the request the dialog stays, is disabled and sends once", async () => {
    await openPublish();
    fireEvent.click(radio(NONE));
    const response = deferred();
    fetchMock.mockReturnValueOnce(response.promise);

    const submit = button(SUBMIT);
    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(button("Публикуем…").disabled).toBe(true);
    expect(button("Отмена").disabled).toBe(true);
    expect(box("Аватар").closest("fieldset")?.disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => response.resolve(Response.json({ ...PROFILE, ...PUBLISHED })));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("«Отмена» forgets the choice", async () => {
    await openPublish();
    fireEvent.click(box("Аватар"));
    fireEvent.click(radio(NONE));
    fireEvent.click(button("Отмена"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(button("Опубликовать"));

    expect(box("Аватар").checked).toBe(false);
    expect(radio(NONE).checked).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("409 asks to reload and blocks the button", async () => {
    await openPublish();
    fireEvent.click(radio(NONE));
    fetchMock.mockResolvedValueOnce(apiError(409, "CONSENT_VERSION_OUTDATED", "r-409"));

    fireEvent.click(button(SUBMIT));

    expect((await screen.findByRole("alert")).textContent).toContain("Текст согласия изменился");
    expect(button("Обновить страницу")).toBeTruthy();
    expect(button(SUBMIT).disabled).toBe(true);
  });

  test.each([
    ["string_too_long", "Не больше 500 символов."],
    ["control_characters", "Недопустимые символы."],
    ["other", "Некорректное значение."],
  ])("the conditions error %s is shown at the field", async (errorType, text) => {
    await openPublish();
    fireEvent.click(radio(SET));
    type("Свои условия", "x");
    fetchMock.mockResolvedValueOnce(
      apiError(422, "VALIDATION_ERROR", "r-422", {
        fields: [{ loc: ["body", "restrictions", "SET", "conditions"], type: errorType }],
      }),
    );

    fireEvent.click(button(SUBMIT));

    expect(await screen.findByText(text)).toBeTruthy();
    expect(field("Свои условия").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("PROFILE_INCOMPLETE closes the dialog and is shown in the form", async () => {
    await openPublish();
    fireEvent.click(radio(NONE));
    fetchMock.mockResolvedValueOnce(
      apiError(422, "PROFILE_INCOMPLETE", "r-inc", { missing_fields: ["headline"] }),
    );

    fireEvent.click(button(SUBMIT));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Заполните обязательное поле: «Заголовок».");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field("Заголовок").getAttribute("aria-invalid")).toBe("true");
  });

  test("a network error keeps the choice for a retry", async () => {
    await openPublish();
    fireEvent.click(box("Аватар"));
    fireEvent.click(radio(NONE));
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    fireEvent.click(button(SUBMIT));

    expect((await screen.findByRole("alert")).textContent).toBe("Не удалось связаться с сервером.");
    expect(box("Аватар").checked).toBe(true);
    expect(button(SUBMIT).disabled).toBe(false);
  });

  test("401 redirects to /login", async () => {
    await openPublish();
    fireEvent.click(radio(NONE));
    fetchMock.mockResolvedValueOnce(apiError(401, "UNAUTHORIZED", "r-401"));

    fireEvent.click(button(SUBMIT));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  test("a change starts from the consent in force and needs a difference", async () => {
    await openChange({
      ...CONSENT,
      categories: ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "BIO"],
      restrictions: { mode: "SET", no_transfer: false, no_processing: true, conditions: "Моё" },
    });
    expect(ticked()).toEqual([
      "DISPLAY_NAME",
      "HEADLINE",
      "GITHUB_LOGIN",
      "BIO",
      "no-processing",
    ]);
    expect(field("Свои условия").value).toBe("Моё");
    expect(button("Сохранить согласие").disabled).toBe(true);
    expect(screen.getByText("Ничего не изменилось.")).toBeTruthy();

    fireEvent.click(box("О себе"));
    expect(button("Сохранить согласие").disabled).toBe(false);
    fireEvent.click(box("О себе"));
    expect(button("Сохранить согласие").disabled).toBe(true);
    type("Свои условия", "");
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...PUBLISHED }));

    fireEvent.click(button("Сохранить согласие"));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toEqual({
      version: "1",
      categories: ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "BIO"],
      restrictions: { mode: "SET", no_transfer: false, no_processing: true, conditions: null },
    });
  });

  test("a consent to an older text can be given again unchanged", async () => {
    await openChange({ ...CONSENT, version: "0" });

    expect(button("Сохранить согласие").disabled).toBe(false);
  });
});

describe("focus after the dialogs", () => {
  /** A real click focuses the button; fireEvent.click does not. */
  function press(name: string) {
    button(name).focus();
    fireEvent.click(button(name));
  }
  const block = () => document.getElementById("consent");

  test("returns to the button when the dialog is cancelled", async () => {
    await renderCabinet({ headline: "Backend" });
    press("Опубликовать");
    fireEvent.click(button("Отмена"));

    await waitFor(() => expect(document.activeElement).toBe(button("Опубликовать")));
  });

  test("goes to the consent block when publication removes the button", async () => {
    await renderCabinet({ headline: "Backend" });
    press("Опубликовать");
    fireEvent.click(screen.getByRole("radio", { name: "Не устанавливаю ограничений" }));
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...PUBLISHED }));
    fireEvent.click(button("Дать согласие и опубликовать"));

    await waitFor(() => expect(document.activeElement).toBe(block()));
  });

  test("the withdrawal: back to the button on cancel, to the block once it is gone", async () => {
    const name = "Отозвать согласие и скрыть профиль";
    await renderCabinet(PUBLISHED);
    press(name);
    fireEvent.click(button("Отмена"));
    await waitFor(() => expect(document.activeElement).toBe(button(name)));

    press(name);
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, headline: "Backend" }));
    fireEvent.click(button("Отозвать и скрыть"));

    await waitFor(() => expect(document.activeElement).toBe(block()));
  });
});

describe("consent block", () => {
  const block = () => within(screen.getByRole("region", { name: "Согласие на распространение" }));
  const fact = (name: string) => block().queryByText(name)?.nextElementSibling?.textContent;

  test("a draft publishes nothing and has no buttons", async () => {
    await renderCabinet();

    expect(block().getByText("Профиль не опубликован, поэтому не публикуется ничего.")).toBeTruthy();
    expect(block().queryByRole("button")).toBeNull();
  });

  test("a published profile shows what is public, the conditions and the consent", async () => {
    await renderCabinet({
      ...PUBLISHED,
      distribution: {
        ...CONSENT,
        categories: ALL_CATEGORIES.filter((c) => c !== "LOCATION" && c !== "PHONE"),
        restrictions: { mode: "SET", no_transfer: true, no_processing: false, conditions: "<b>x</b>" },
      },
    });

    expect(fact("Публикуется")).toBe(
      "Отображаемое имя, Заголовок, Логин GitHub, Аватар, О себе, Ссылки, Email, Проекты",
    );
    expect(fact("Условия")).toBe(
      "Запрещена передача третьим лицам, кроме предоставления доступа.Свои условия: <b>x</b>",
    );
    expect(fact("Согласие")).toContain("от 05.12.2026 · версия 1");
    expect(block().getByRole("link", { name: "текст согласия" }).getAttribute("href")).toBe(
      "/consent/1",
    );
  });

  test("a full consent has no «Не публикуется» anywhere", async () => {
    await renderCabinet(PUBLISHED);

    expect(fact("Условия")).toBe("Ограничений не установлено");
    expect(fact("Каталог")).toMatch(/^Профиль участвует в каталоге\. Карточка видна/);
    expect(screen.queryByText("Не публикуется")).toBeNull();
  });

  test("the catalog has a row of its own and is not in the lists", async () => {
    await renderCabinet({
      ...PUBLISHED,
      distribution: { ...CONSENT, categories: ALL_CATEGORIES.filter((c) => c !== "CATALOG") },
    });

    expect(fact("Каталог")).toMatch(/^Профиль не участвует в каталоге\. Добавить его можно/);
    expect(fact("Публикуется")).not.toContain("Каталог");
    expect(block().queryByText("Не публикуется")).toBeNull();
    expect(block().getByRole("link", { name: "каталоге" }).getAttribute("href")).toBe("/developers");
  });

  test("a published profile without a consent can give one", async () => {
    await renderCabinet({ ...PUBLISHED, distribution: null });

    expect(block().getByText(/^Согласия на распространение нет/)).toBeTruthy();
    fireEvent.click(button("Опубликовать"));

    expect(await screen.findByRole("dialog", { name: "Публикация профиля" })).toBeTruthy();
  });

  test("unsaved edits block the change but not the withdrawal, which keeps them", async () => {
    await renderCabinet(PUBLISHED);
    type("О себе", "draft");
    expect((block().getByRole("button", { name: "Изменить согласие" }) as HTMLButtonElement).disabled).toBe(true);
    expect(block().getByText("Сохраните изменения профиля, чтобы изменить согласие.")).toBeTruthy();

    fireEvent.click(button("Отозвать согласие и скрыть профиль"));
    expect(document.activeElement).toBe(button("Отмена"));
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, headline: "Backend" }));
    fireEvent.click(button("Отозвать и скрыть"));

    expect(await screen.findByText("Черновик · PRIVATE")).toBeTruthy();
    expect(lastRequest()[0]).toBe("http://api.test/api/v1/profile/unpublish");
    expect(field("О себе").value).toBe("draft");
    expect(button("Сохранить").disabled).toBe(false);
    expect(screen.queryByRole("link", { name: "/u/ann" })).toBeNull();
  });

  test("/me#consent scrolls to the block once the profile has loaded", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.location.hash = "#consent";
    try {
      await renderCabinet();
      expect(scroll.mock.contexts).toEqual([document.getElementById("consent")]);
    } finally {
      window.location.hash = "";
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });
});

describe("«Не публикуется»", () => {
  const REQUIRED = { ...CONSENT, categories: ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN"] };
  const marked = () =>
    [...document.querySelectorAll("form [id$=-hint]")]
      .filter((hint) => hint.textContent?.startsWith("Нет в согласии на распространение."))
      .map((hint) => hint.id.replace("-hint", ""));

  test("marks the fields and contacts of the missing categories, empty or not", async () => {
    await renderCabinet({
      ...PUBLISHED,
      distribution: REQUIRED,
      contacts: [
        { type: "OTHER", value: "https://a.example/", label: "Blog", url: "https://a.example/" },
      ],
    });

    expect(marked()).toEqual([
      "profile-location",
      "profile-bio",
      "contact-EMAIL",
      "contact-TELEGRAM",
      "contact-LINKEDIN",
      "contact-PHONE",
    ]);
    const row = within(screen.getByRole("group", { name: "Другой способ 1" }));
    expect(row.getByText("Не публикуется")).toBeTruthy();
    expect(row.getByText(/^Нет в согласии на распространение\./)).toBeTruthy();
  });

  test("LINKS covers Telegram and LinkedIn, not email", async () => {
    await renderCabinet({
      ...PUBLISHED,
      distribution: { ...CONSENT, categories: ALL_CATEGORIES.filter((c) => c !== "LINKS") },
    });

    expect(marked()).toEqual(["contact-TELEGRAM", "contact-LINKEDIN"]);
  });

  test("the link in the hint opens the dialog", async () => {
    await renderCabinet({
      ...PUBLISHED,
      distribution: { ...CONSENT, categories: ALL_CATEGORIES.filter((c) => c !== "BIO") },
    });

    fireEvent.click(
      within(document.getElementById("profile-bio-hint")!).getByRole("button", {
        name: "Изменить согласие",
      }),
    );

    expect(await screen.findByRole("dialog", { name: "Изменить согласие" })).toBeTruthy();
  });

  test("a draft has no marks", async () => {
    await renderCabinet();

    expect(marked()).toEqual([]);
  });
});

describe("logout", () => {
  test("204 redirects to /login", async () => {
    await renderCabinet();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    fireEvent.click(button("Выйти"));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    const [url, init] = lastRequest();
    expect(url).toBe("http://api.test/api/v1/auth/logout");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("include");
  });

  test("a failure is shown and the user stays", async () => {
    await renderCabinet();
    fetchMock.mockResolvedValueOnce(apiError(500, "INTERNAL_ERROR", "r-logout"));

    fireEvent.click(button("Выйти"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Код запроса: r-logout");
    expect(replace).not.toHaveBeenCalled();
    expect(button("Выйти").disabled).toBe(false);
  });
});

describe("contacts", () => {
  const EMAIL = { type: "EMAIL", value: "ann@example.com", label: null, url: "mailto:ann@example.com" };
  const TELEGRAM = { type: "TELEGRAM", value: "ann_dev", label: null, url: "https://t.me/ann_dev" };
  const LINKEDIN = {
    type: "LINKEDIN",
    value: "ann-dev",
    label: null,
    url: "https://www.linkedin.com/in/ann-dev",
  };
  const PHONE = { type: "PHONE", value: "+79123456789", label: null, url: "tel:+79123456789" };
  const OTHER = { type: "OTHER", value: "https://a.example/", label: "Blog", url: "https://a.example/" };

  const ADD = "+ Другие способы связи";
  const hint = (id: string) => document.getElementById(`contact-${id}-hint`)?.textContent;
  const error = (id: string) => document.getElementById(`contact-${id}-error`)?.textContent;
  const rowField = (n: number, name: string) =>
    within(screen.getByRole("group", { name: `Другой способ ${n}` })).getByRole("textbox", {
      name,
    }) as HTMLInputElement;
  const sentBody = () => JSON.parse(lastRequest()[1]?.body as string);

  test("a private profile is told that contacts appear after publication", async () => {
    await renderCabinet();

    expect(
      screen.getByText(/^Контакты станут видны на публичной странице после публикации профиля\./),
    ).toBeTruthy();
  });

  test("a published profile is warned that contacts are public at once", async () => {
    await renderCabinet(PUBLISHED);

    expect(
      screen.getByText(/^Профиль опубликован: сохранённые контакты из согласия сразу видны/),
    ).toBeTruthy();
  });

  test("stored contacts fill the fields, with «Сохранено как» and no counters", async () => {
    await renderCabinet({ contacts: [OTHER, PHONE, LINKEDIN, TELEGRAM, EMAIL] });

    expect(field("Email").value).toBe("ann@example.com");
    expect(field("Telegram").value).toBe("@ann_dev");
    expect(field("LinkedIn").value).toBe("https://www.linkedin.com/in/ann-dev");
    expect(field("Телефон").value).toBe("+79123456789");
    expect(rowField(1, "Название").value).toBe("Blog");
    expect(hint("EMAIL")).toBe("Сохранено как: ann@example.com");
    expect(hint("TELEGRAM")).toBe("Сохранено как: @ann_dev");
    expect(hint("LINKEDIN")).toBe("Сохранено как: in/ann-dev");
    expect(hint("PHONE")).toBe("Сохранено как: +79123456789");
    expect(document.getElementById("contact-EMAIL-count")).toBeNull();
    // The stored order differs from the one the form sends; that alone is no change.
    expect(button("Сохранить").disabled).toBe(true);

    type("Telegram", "@other");

    expect(hint("TELEGRAM")).toBe("Имя пользователя или ссылка t.me/…");
  });

  test("contacts are not sent when only another field changed", async () => {
    await renderCabinet({ contacts: [EMAIL, OTHER] });
    type("Отображаемое имя", "Anna");
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...PROFILE, display_name: "Anna", contacts: [EMAIL, OTHER] }),
    );

    fireEvent.click(button("Сохранить"));

    expect(await screen.findByText("Сохранено")).toBeTruthy();
    expect(sentBody()).toEqual({ display_name: "Anna" });
  });

  test("the whole list is sent in the page order; the form then shows the response", async () => {
    await renderCabinet();
    type("Email", " Ann@Example.com ");
    type("Телефон", "+7 (912) 345-67-89");
    type("Telegram", "t.me/ann_dev");
    fireEvent.click(button(ADD));
    fireEvent.change(rowField(1, "Название"), { target: { value: "Blog" } });
    fireEvent.change(rowField(1, "Ссылка"), { target: { value: "https://a.example/" } });
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...PROFILE, contacts: [TELEGRAM, EMAIL, PHONE, OTHER] }),
    );

    fireEvent.click(button("Сохранить"));

    expect(await screen.findByText("Сохранено")).toBeTruthy();
    expect(sentBody()).toEqual({
      contacts: [
        { type: "TELEGRAM", value: "t.me/ann_dev" },
        { type: "EMAIL", value: " Ann@Example.com " },
        { type: "PHONE", value: "+7 (912) 345-67-89" },
        { type: "OTHER", value: "https://a.example/", label: "Blog" },
      ],
    });
    expect(field("Email").value).toBe("ann@example.com");
    expect(field("Telegram").value).toBe("@ann_dev");
    expect(field("Телефон").value).toBe("+79123456789");
    expect(button("Сохранить").disabled).toBe(true);
  });

  test("clearing every contact sends an empty list", async () => {
    await renderCabinet({ contacts: [EMAIL, OTHER] });
    type("Email", "  ");
    fireEvent.click(button("Удалить: другой способ 1"));
    fetchMock.mockResolvedValueOnce(Response.json(PROFILE));

    fireEvent.click(button("Сохранить"));

    expect(await screen.findByText("Сохранено")).toBeTruthy();
    expect(sentBody()).toEqual({ contacts: [] });
  });

  test("a stored LinkedIn is sent again as a link the server accepts", async () => {
    await renderCabinet();
    type("LinkedIn", "linkedin.com/in/ann-dev/");
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, contacts: [LINKEDIN] }));
    fireEvent.click(button("Сохранить"));
    expect(await screen.findByText("Сохранено")).toBeTruthy();

    type("Телефон", "+79123456789");
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, contacts: [LINKEDIN, PHONE] }));
    fireEvent.click(button("Сохранить"));

    expect(await screen.findByText("Сохранено")).toBeTruthy();
    expect(sentBody()).toEqual({
      contacts: [
        { type: "LINKEDIN", value: "https://www.linkedin.com/in/ann-dev" },
        { type: "PHONE", value: "+79123456789" },
      ],
    });
  });

  test("a server error lands on its field although empty fields were not sent", async () => {
    await renderCabinet();
    type("Email", "ann@example.com");
    type("Телефон", "89123456789");
    fireEvent.click(button(ADD));
    fireEvent.click(button(ADD));
    // Row 1 stays empty and is not sent; row 2 has a link without a name.
    fireEvent.change(rowField(2, "Ссылка"), { target: { value: "javascript:alert(1)" } });
    fetchMock.mockResolvedValueOnce(
      apiError(422, "VALIDATION_ERROR", "r-422", {
        fields: [
          { loc: ["body", "contacts", 1, "value"], type: "invalid_phone" },
          { loc: ["body", "contacts", 2, "value"], type: "invalid_url" },
          { loc: ["body", "contacts", 2, "label"], type: "missing" },
        ],
      }),
    );

    fireEvent.click(button("Сохранить"));

    await waitFor(() => expect(field("Телефон").getAttribute("aria-invalid")).toBe("true"));
    expect(sentBody().contacts.map((item: Contact) => item.type)).toEqual([
      "EMAIL",
      "PHONE",
      "OTHER",
    ]);
    expect(error("PHONE")).toBe("Укажите номер с плюсом, например +79991234567.");
    expect(field("Телефон").getAttribute("aria-describedby")).toContain("contact-PHONE-error");
    expect(error("other-1-url")).toBe("Допустимы только ссылки http и https.");
    expect(error("other-1-label")).toBe("Укажите название.");
    expect(error("other-0-url")).toBeUndefined();
    expect(field("Email").getAttribute("aria-invalid")).toBeNull();
    expect(field("Телефон").value).toBe("89123456789");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test.each([
    [
      "Email",
      "EMAIL",
      "invalid_email",
      "Укажите адрес латиницей: кириллические домены пока не поддерживаются.",
    ],
    [
      "Telegram",
      "TELEGRAM",
      "invalid_telegram",
      "Нужно имя пользователя или ссылка на профиль, а не приглашение.",
    ],
    [
      "LinkedIn",
      "LINKEDIN",
      "invalid_linkedin",
      "Нужна ссылка на профиль вида linkedin.com/in/имя.",
    ],
  ])("%s shows the text of its error type", async (name, id, errorType, text) => {
    await renderCabinet();
    type(name, "x");
    fetchMock.mockResolvedValueOnce(
      apiError(422, "VALIDATION_ERROR", "r-422", {
        fields: [{ loc: ["body", "contacts", 0, "value"], type: errorType }],
      }),
    );

    fireEvent.click(button("Сохранить"));

    await waitFor(() => expect(error(id)).toBe(text));
  });

  test("a list error is shown as the generic error", async () => {
    await renderCabinet();
    type("Email", "ann@example.com");
    fetchMock.mockResolvedValueOnce(
      apiError(422, "VALIDATION_ERROR", "r-list", {
        fields: [{ loc: ["body", "contacts"], type: "duplicate_contact_type" }],
      }),
    );

    fireEvent.click(button("Сохранить"));

    expect((await screen.findByRole("alert")).textContent).toContain("Код запроса: r-list");
  });

  test("at most 3 other contacts; empty rows are not a change", async () => {
    await renderCabinet();
    expect(screen.getByText("Добавлено 0 из 3")).toBeTruthy();

    fireEvent.click(button(ADD));
    expect(screen.getByText("Добавлено 1 из 3")).toBeTruthy();
    fireEvent.click(button(ADD));
    fireEvent.click(button(ADD));

    expect(button(ADD).disabled).toBe(true);
    expect(screen.getByText("Максимум 3 других способа связи")).toBeTruthy();
    expect(screen.getAllByRole("group")).toHaveLength(3);
    expect(rowField(1, "Название").maxLength).toBe(40);
    expect(button("Сохранить").disabled).toBe(true);

    fireEvent.click(button("Удалить: другой способ 2"));

    expect(button(ADD).disabled).toBe(false);
    expect(screen.getByText("Добавлено 2 из 3")).toBeTruthy();
  });
});
