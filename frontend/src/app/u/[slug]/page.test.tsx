// @vitest-environment node
// Server components: rendered to static HTML, as a visitor without JS gets them.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ApiError } from "@/lib/api";

import PublicProfilePage, { generateMetadata } from "./page";

const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  permanentRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

// headers() identifies the request; a new object per test is a new request.
const request = vi.hoisted(() => ({ current: {} as object }));
vi.mock("next/headers", () => ({ headers: async () => request.current }));

const fetchMock = vi.fn<typeof fetch>();

// Our copy of the avatar (ADR-0032).
const AVATAR =
  "/media/avatars/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.webp";

const PROFILE = {
  slug: "ann",
  display_name: "Ann Lee",
  headline: "Backend-разработчик",
  bio: "Первая строка\nВторая строка",
  location: "Berlin",
  avatar_url: AVATAR,
  github_login: "ann-gh",
  featured: [],
  other: [],
  distribution: { restrictions: { mode: "NONE" } },
};

const PROJECT = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Shop",
  summary: "Payments",
  role: "Backend",
  technologies: ["Python"],
};

beforeEach(() => {
  request.current = {};
  vi.stubEnv("API_INTERNAL_URL", "http://backend.internal:8000");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://browser.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  navigation.notFound.mockClear();
  navigation.permanentRedirect.mockClear();
});

function props(slug: string) {
  return { params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) };
}

async function renderPage(profile: Record<string, unknown> = {}, slug = "ann") {
  fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...profile }));
  return renderToStaticMarkup(await PublicProfilePage(props(slug)));
}

function errorResponse(status: number, code: string) {
  return Response.json(
    { error: { code, message: code, details: {}, request_id: "r-1" } },
    { status },
  );
}

describe("profile", () => {
  test("renders every public field on the server", async () => {
    const html = await renderPage({ email: "ann@example.com", status: "PUBLISHED" });

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://backend.internal:8000/api/v1/public/profiles/ann",
    );
    expect(html).toContain("Ann Lee");
    expect(html).toContain("@ann-gh");
    expect(html).toContain("Класс");
    expect(html).toContain("Backend-разработчик");
    expect(html).toContain("Локация: Berlin");
    expect(html).toContain("О себе");
    expect(html).toContain("От автора");
    expect(html).toContain(`src="http://browser.test${AVATAR}"`);
    expect(html.match(/Источник: GitHub/g)).toHaveLength(2);
    expect(html).toContain('href="/login"');
    expect(html).not.toContain("ann@example.com");
    expect(html).not.toContain("PUBLISHED");
  });

  test("the GitHub button opens the login on github.com without referrer or opener", async () => {
    const html = await renderPage();

    expect(html).toMatch(
      /<a href="https:\/\/github.com\/ann-gh" target="_blank" rel="noopener noreferrer"[^>]*>GitHub<\/a>/,
    );
  });

  test("empty location and bio are hidden", async () => {
    const html = await renderPage({ location: null, bio: null });

    expect(html).not.toContain("Локация");
    expect(html).not.toContain("О себе");
    // Only the mark of «Условия распространения», which is always there.
    expect(html.match(/От автора/g)).toHaveLength(1);
  });

  test.each([
    ["http", "http://avatars.example/1.png"],
    ["javascript", "javascript:alert(1)"],
    ["null", null],
  ])("an avatar_url that is %s shows the pixel avatar", async (_name, avatarUrl) => {
    const html = await renderPage({ avatar_url: avatarUrl });

    expect(html).not.toContain("<img");
    expect(html).toContain('viewBox="0 0 16 16"');
  });

  test("markup in the fields is shown as text", async () => {
    const html = await renderPage({
      display_name: "<b>Ann</b>",
      headline: "<script>alert(1)</script>",
      bio: '<img src=x onerror="alert(1)"> **bold**',
      location: "<i>Berlin</i>",
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>Ann");
    expect(html).toContain("&lt;b&gt;Ann&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; **bold**");
    expect(html).toContain("&lt;i&gt;Berlin&lt;/i&gt;");
  });

  test("line breaks in bio are kept", async () => {
    const html = await renderPage();

    expect(html).toMatch(/class="[^"]*whitespace-pre-line[^"]*">Первая строка\nВторая строка</);
  });
});

describe("projects", () => {
  test("are in the server HTML, featured by position, with one API call", async () => {
    const html = await renderPage({
      featured: [
        { ...PROJECT, id: "b", title: "Second featured", position: 2 },
        { ...PROJECT, id: "a", title: "First featured", position: 1 },
      ],
      other: [
        { ...PROJECT, id: "c", title: "Newer other" },
        { ...PROJECT, id: "d", title: "Older other" },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const order = [
      "Главные проекты",
      "First featured",
      "Second featured",
      "Другие проекты",
      "Newer other",
      "Older other",
    ].map((text) => html.indexOf(text));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain("Главный 1");
    expect(html).toContain("Моя роль: Backend");
    expect(html).toContain('href="#projects"');
  });

  test("no projects: no project area", async () => {
    const html = await renderPage();

    expect(html).not.toContain("Главные проекты");
    expect(html).not.toContain("Другие проекты");
    expect(html).not.toContain('id="projects"');
    expect(html).not.toContain('href="#projects"');
  });

  test("markup in project fields is shown as text", async () => {
    const markup = {
      title: "<script>alert(1)</script>",
      summary: "<b>bold</b> **md**",
      role: '<img src=x onerror="alert(1)">',
      technologies: ["<i>Py</i>"],
    };
    const html = await renderPage({
      featured: [{ ...PROJECT, ...markup, id: "a", position: 1 }],
      other: [{ ...PROJECT, ...markup, id: "b" }],
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>bold");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<i>Py");
    expect(html.match(/&lt;script&gt;alert\(1\)&lt;\/script&gt;/g)).toHaveLength(2);
    expect(html.match(/&lt;b&gt;bold&lt;\/b&gt; \*\*md\*\*/g)).toHaveLength(2);
    expect(html).toContain("Моя роль: &lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html.match(/&lt;i&gt;Py&lt;\/i&gt;/g)).toHaveLength(2);
  });

  test("project fields outside the whitelist are not rendered", async () => {
    const html = await renderPage({
      other: [{ ...PROJECT, contribution: "SECRET-CONTRIBUTION", status: "PUBLISHED" }],
    });

    expect(html).toContain("Shop");
    expect(html).not.toContain("SECRET-CONTRIBUTION");
    expect(html).not.toContain("PUBLISHED");
  });

  test.each([
    ["no featured", { featured: undefined }],
    ["no other", { other: undefined }],
  ])("a response with %s goes to the error page", async (_name, profile) => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...PROFILE, ...profile }));

    await expect(PublicProfilePage(props("ann"))).rejects.toBeInstanceOf(ApiError);
    expect(navigation.notFound).not.toHaveBeenCalled();
  });
});

describe("slug and errors", () => {
  test.each(["a", "ab", "-ann", "ann-", "ann_lee", "a".repeat(40), "ann%2F..", ""])(
    "malformed slug %j is a 404 without an API call",
    async (slug) => {
      await expect(PublicProfilePage(props(slug))).rejects.toThrow("NEXT_NOT_FOUND");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test.each(["abc", "a-1", "a".repeat(39)])("valid slug %j reaches the API", async (slug) => {
    await renderPage({ slug }, slug);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `http://backend.internal:8000/api/v1/public/profiles/${slug}`,
    );
  });

  test("an uppercase slug redirects to the lowercase address without an API call", async () => {
    await expect(PublicProfilePage(props("Ann-Lee"))).rejects.toThrow("NEXT_REDIRECT /u/ann-lee");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("an uppercase malformed slug is a 404, not a redirect", async () => {
    await expect(PublicProfilePage(props("Ann_Lee"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(navigation.permanentRedirect).not.toHaveBeenCalled();
  });

  test("an API 404 calls notFound()", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(404, "NOT_FOUND"));

    await expect(PublicProfilePage(props("ann"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(navigation.notFound).toHaveBeenCalledTimes(1);
  });

  test("an API 500 throws to the error page, not notFound()", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(500, "INTERNAL_ERROR"));

    await expect(PublicProfilePage(props("ann"))).rejects.toBeInstanceOf(ApiError);
    expect(navigation.notFound).not.toHaveBeenCalled();
  });

  test("metadata and page share one API call per request, also after a failure", async () => {
    fetchMock.mockResolvedValue(errorResponse(500, "INTERNAL_ERROR"));

    await expect(PublicProfilePage(props("ann"))).rejects.toBeInstanceOf(ApiError);
    await generateMetadata(props("ann"));
    await generateMetadata(props("ann"));

    expect(fetchMock).toHaveBeenCalledTimes(1);

    request.current = {};
    await generateMetadata(props("ann"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("the GitHub block", () => {
  const GITHUB = {
    full_name: "ann/shop",
    html_url: "https://github.com/ann/shop",
    description: "A small shop",
    languages: [{ name: "Python", bytes: 10 }],
    pushed_at: "2020-02-03T04:05:06Z",
    is_fork: false,
    parent_full_name: null,
    is_archived: false,
    relation: "OWNER",
    synced_at: "2026-11-01T00:00:00Z",
  };

  test("is in the server HTML of a card and a row, without pushed_at", async () => {
    const html = await renderPage({
      featured: [{ ...PROJECT, id: "a", github: GITHUB, position: 1 }],
      other: [{ ...PROJECT, id: "b", github: GITHUB }],
    });

    const date = /Данные GitHub от <time dateTime="2026-11-01T00:00:00Z">01\.11\.2026/g;
    expect(html.match(date)).toHaveLength(2);
    expect(html).not.toContain("2020");
  });

  test("a wrong shape leaves the card and the profile working, with one log line", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const html = await renderPage({
      other: [{ ...PROJECT, github: { ...GITHUB, synced_at: "x" } }],
    });

    expect(html).toContain("Ann Lee");
    expect(html).toContain("Payments");
    expect(html).not.toContain("Данные GitHub");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("generateMetadata", () => {
  test("title is «display_name — headline», description the headline", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(PROFILE));

    await expect(generateMetadata(props("ann"))).resolves.toEqual({
      title: "Ann Lee — Backend-разработчик",
      description: "Backend-разработчик",
    });
  });

  test("projects do not change the metadata", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...PROFILE, featured: [{ ...PROJECT, position: 1 }], other: [PROJECT] }),
    );

    await expect(generateMetadata(props("ann"))).resolves.toEqual({
      title: "Ann Lee — Backend-разработчик",
      description: "Backend-разработчик",
    });
  });

  test("a malformed slug gives the neutral title without an API call", async () => {
    await expect(generateMetadata(props("ann_lee"))).resolves.toEqual({
      title: "Developer Profile Platform",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ["a 404", () => errorResponse(404, "NOT_FOUND")],
    ["a 500", () => errorResponse(500, "INTERNAL_ERROR")],
  ])("%s gives the neutral title", async (_name, response) => {
    fetchMock.mockResolvedValueOnce(response());

    await expect(generateMetadata(props("ann"))).resolves.toEqual({
      title: "Developer Profile Platform",
    });
  });

  test("a network failure gives the neutral title", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    await expect(generateMetadata(props("ann"))).resolves.toEqual({
      title: "Developer Profile Platform",
    });
  });
});
