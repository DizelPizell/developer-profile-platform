// @vitest-environment node
// Server components: rendered to static HTML, as a visitor without JS gets them.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ApiError, NetworkError } from "@/lib/api";

import CatalogError from "./error";
import DevelopersPage from "./page";

const fetchMock = vi.fn<typeof fetch>();
const API = "http://backend.internal:8000/api/v1/public/profiles";
const ID = "11111111-1111-4111-8111-111111111111";

const CARD = {
  slug: "ann",
  display_name: "Ann Lee",
  headline: "Backend-разработчик",
  avatar_url: null,
  location: null,
  projects: [{ id: ID, title: "Shop", technologies: ["Python", "C++"] }],
};

beforeEach(() => {
  vi.stubEnv("API_INTERNAL_URL", "http://backend.internal:8000");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://browser.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

type Search = Record<string, string | string[]>;

async function open(search: Search = {}) {
  return renderToStaticMarkup(
    await DevelopersPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve(search),
    }),
  );
}

function renderPage(search: Search = {}, items: unknown[] = [CARD], next: unknown = null) {
  fetchMock.mockResolvedValueOnce(Response.json({ items, next_page: next }));
  return open(search);
}

const withTechnologies = (...technologies: string[]) => ({
  ...CARD,
  projects: [{ id: ID, title: "Shop", technologies }],
});

/** The href of the link with this text, unescaped. */
function href(html: string, text: string): string | undefined {
  const links = [...html.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/g)];
  return links.find(([, , content]) => content === text)?.[1].replaceAll("&amp;", "&");
}

describe("the request", () => {
  test("an empty q and technology do not reach the API", async () => {
    const html = await renderPage({ q: "  ", technology: ["", " "], page: "" });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${API}?page=1`]);
    expect(html).not.toContain("Сбросить всё");
  });

  test("sends the trimmed search, a technology in another case once", async () => {
    await renderPage({ q: " ann ", technology: ["React", "react ", "Ruby  on Rails"], page: "2" });

    expect(fetchMock.mock.calls[0][0]).toBe(
      `${API}?q=ann&technology=React&technology=Ruby+on+Rails&page=2`,
    );
  });

  test("a page that is not a number is left to the API to refuse", async () => {
    await renderPage({ page: "abc" });

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}?page=0`);
  });
});

describe("the card", () => {
  test("links the profile and the project; hidden fields leave no trace", async () => {
    const html = await renderPage();

    expect(href(html, "Ann Lee")).toBe("/u/ann");
    expect(href(html, "Shop")).toBe(`/u/ann/projects/${ID}`);
    expect(html).toContain("Сначала новые профили");
    expect(html).not.toContain("Локация");
    expect(html).not.toContain("<img");
  });

  test("shows our copy of the avatar and the location", async () => {
    const html = await renderPage({}, [
      { ...CARD, avatar_url: "/media/avatars/a/b.webp", location: "Berlin" },
    ]);

    expect(html).toContain('src="http://browser.test/media/avatars/a/b.webp"');
    expect(html).toContain("Локация: Berlin");
  });

  test("fields outside the whitelist are not rendered, markup is text", async () => {
    const html = await renderPage({}, [
      { ...CARD, headline: "<b>bold</b>", email: "ann@example.com", contacts: ["SECRET"] },
    ]);

    expect(html).toContain("&lt;b&gt;bold&lt;/b&gt;");
    expect(html).not.toContain("ann@example.com");
    expect(html).not.toContain("SECRET");
  });
});

describe("technologies", () => {
  test("a chip adds the technology, keeps q and drops the page", async () => {
    const html = await renderPage({ q: "ann", technology: "React", page: "3" });

    expect(href(html, "C++")).toBe("/developers?q=ann&technology=React&technology=C%2B%2B");
  });

  test("a selected one is marked in any case, is not a link and can be removed", async () => {
    const html = await renderPage({ q: "ann", technology: ["python", "C++"], page: "2" });

    expect(href(html, "Python")).toBeUndefined();
    expect(html).toContain('<span class="sr-only">Выбрана: </span>Python');
    expect(html).toContain('aria-label="Убрать: python"');
    expect(href(html, "python ×")).toBe("/developers?q=ann&technology=C%2B%2B");
    expect(href(html, "Сбросить всё")).toBe("/developers");
    expect(html).toContain('<input type="hidden" name="technology" value="python"/>');
  });

  test("a selected one beyond the first six is shown, in the author's order", async () => {
    const names = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"];
    const html = await renderPage({ technology: "t8" }, [withTechnologies(...names)]);

    const shown = names.filter((name) => html.includes(`>${name}</a>`) || html.includes(`</span>${name}</span>`));
    expect(shown).toEqual(["T1", "T2", "T3", "T4", "T5", "T8"]);
    expect(html.indexOf(">T5<")).toBeLessThan(html.indexOf(">T8<"));
    expect(html).toContain("ещё 2");
  });

  test("three selected: the other chips are text and the field is gone", async () => {
    const technology = ["Python", "React", "Docker"];
    const html = await renderPage({ technology }, [withTechnologies("Python", "Redis")]);

    expect(html).toMatch(/<span class="[^"]*">Redis<\/span>/);
    expect(html).not.toContain('id="catalog-technology"');
    expect(html).toContain("Можно выбрать до трёх технологий.");
    expect(html.match(/type="hidden" name="technology"/g)).toHaveLength(3);
  });
});

describe("pages", () => {
  test("«Дальше» only with next_page, «Назад» only after page 1, both keep the search", async () => {
    const first = await renderPage({ q: "ann" }, [CARD], 2);
    expect(href(first, "Дальше ›")).toBe("/developers?q=ann&page=2");
    expect(first).not.toContain("‹ Назад");

    const second = await renderPage({ q: "ann", page: "2" });
    expect(href(second, "‹ Назад")).toBe("/developers?q=ann");
    expect(second).toContain("Страница 2");
    expect(second).not.toContain("Дальше ›");
  });
});

describe("messages", () => {
  test.each<[string, Search, string, string, string]>([
    ["no search", {}, "В каталоге пока никого нет", "Создать свой профиль", "/login"],
    ["a search", { q: "ann" }, "Никого не нашлось", "Сбросить всё", "/developers"],
    [
      "a later page",
      { technology: "React", page: "4" },
      "На этой странице никого нет",
      "К первой странице",
      "/developers?technology=React",
    ],
  ])("an empty list with %s", async (_name, search, title, link, target) => {
    const html = await renderPage(search, []);

    expect(html).toContain(title);
    expect(href(html, link)).toBe(target);
    expect(html).toContain('role="search"');
    expect(html).not.toContain("Сначала новые профили");
  });

  test("a 422 keeps the form and offers a reset", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: "VALIDATION_ERROR", message: "x" } }, { status: 422 }),
    );
    const html = await open({ q: "a" });

    expect(html).toContain("Не удалось выполнить поиск");
    expect(html).toContain('value="a"');
    expect(href(html, "Сбросить всё")).toBe("/developers");
  });

  test("any other failure goes to the error screen", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await expect(open()).rejects.toBeInstanceOf(ApiError);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(open()).rejects.toBeInstanceOf(NetworkError);

    const html = renderToStaticMarkup(<CatalogError error={new Error("SECRET")} retry={() => {}} />);
    expect(html).toContain("Не удалось загрузить каталог");
    expect(html).toContain("Попробуйте ещё раз через минуту.");
    expect(html).toContain("Повторить");
    expect(html).not.toContain("SECRET");
  });
});
