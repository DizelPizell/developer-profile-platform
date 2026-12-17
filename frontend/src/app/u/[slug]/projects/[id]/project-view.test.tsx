import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { PublicGitHub, PublicProjectPage } from "@/lib/api";

import { ProjectView } from "./project-view";

const MEDIA = "/media/projects/p1";

const SHOTS = [
  { url: `${MEDIA}/a.webp`, caption: "Главный экран", width: 1280, height: 800 },
  { url: `${MEDIA}/b.webp`, caption: null, width: 1024, height: 768 },
  { url: `${MEDIA}/c.webp`, caption: "Отчёт", width: 800, height: 600 },
];

const PROJECT: PublicProjectPage = {
  id: "p1",
  title: "Shop",
  summary: "Payments",
  description: "Подробности",
  problem: "Медленная оплата",
  results: "Быстрее",
  role: "Backend",
  contribution: "Первая строка\nВторая строка",
  technologies: ["Python", "FastAPI", "PostgreSQL", "Celery"],
  demo_url: "https://demo.example.com/shop",
  screenshots: SHOTS,
  github: null,
  readme: null,
  owner: { slug: "ann", display_name: "Ann Lee" },
};

const GITHUB: PublicGitHub = {
  full_name: "ann/shop",
  html_url: "https://github.com/ann/shop",
  description: "A small shop",
  languages: [{ name: "Python", bytes: 100 }],
  is_fork: false,
  parent_full_name: null,
  is_archived: false,
  relation: "OWNER",
  synced_at: "2026-11-01T00:00:00Z",
};

// The analytics tracker posts events from the page.
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://browser.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(null, { status: 202 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const sentEvents = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string));

describe("analytics", () => {
  test("the page sends PROJECT_VIEW; the demo and the repository send clicks with its id", () => {
    const root = view({ github: GITHUB });
    const link = (text: string) => [...root.querySelectorAll("a")].find((a) => a.textContent === text)!;

    fireEvent.click(link("Открыть демо ↗"));
    fireEvent.click(link("ann/shop"));
    // Screenshots and the link back to the profile are not counted.
    fireEvent.click(link("‹ Ann Lee"));

    expect(sentEvents()).toEqual([
      { type: "PROJECT_VIEW", slug: "ann", project_id: "p1" },
      { type: "DEMO_CLICK", slug: "ann", project_id: "p1" },
      { type: "GITHUB_CLICK", slug: "ann", project_id: "p1" },
    ]);
  });
});

function view(changes: Partial<PublicProjectPage> = {}) {
  return render(<ProjectView project={{ ...PROJECT, ...changes }} />).container;
}

function headings(root: Element) {
  return [...root.querySelectorAll("h1, h2")].map((h) => h.textContent);
}

function section(root: Element, title: string) {
  const heading = [...root.querySelectorAll("h2")].find((h) => h.textContent === title);
  return heading?.closest("section") ?? null;
}

describe("the page", () => {
  test("puts the blocks in order: title, demo, screenshots, texts, GitHub, README", () => {
    expect(headings(view({ github: GITHUB, readme: { markdown: "x", html_url: README_URL } }))).toEqual([
      "Shop",
      "Демо",
      "Скриншоты",
      "Задача",
      "Мой вклад",
      "Результат",
      "Подробнее",
      "Данные GitHub",
      "README",
    ]);
  });

  test("shows the title block and every technology in order", () => {
    const root = view();
    const technologies = root.querySelector('ul[aria-label="Технологии"]')!;

    expect(root.querySelector("h1")?.textContent).toBe("Shop");
    expect([...technologies.querySelectorAll("li")].map((li) => li.textContent)).toEqual(
      PROJECT.technologies,
    );
    expect(root.textContent).toContain("Моя роль: Backend");
  });

  test("links back to the owner's profile by name", () => {
    expect(view().querySelector('a[href="/u/ann"]')?.textContent).toBe("‹ Ann Lee");
  });

  test("keeps line breaks of a text as text", () => {
    const text = section(view(), "Мой вклад")?.querySelector("p");

    expect(text?.textContent).toBe("Первая строка\nВторая строка");
    expect(text?.className).toContain("whitespace-pre-line");
  });

  test("escapes every value", () => {
    const root = view({ title: "<script>alert(1)</script>", problem: "<img src=x onerror=alert(1)>" });

    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelector('img[src="x"]')).toBeNull();
    expect(root.querySelector("h1")?.textContent).toBe("<script>alert(1)</script>");
  });

  test("hides the empty texts and shows no stubs", () => {
    const shown = headings(view({ problem: null, results: null, description: null }));

    expect(shown).not.toContain("Задача");
    expect(shown).not.toContain("Результат");
    expect(shown).not.toContain("Подробнее");
    expect(shown).toContain("Мой вклад");
  });

  test("without a demo and screenshots has neither section and says nothing about them", () => {
    const root = view({ demo_url: null, screenshots: [] });

    expect(headings(root)).not.toContain("Демо");
    expect(headings(root)).not.toContain("Скриншоты");
    expect(root.textContent).not.toMatch(/нет демо|нет скриншотов/i);
  });
});

describe("the demo block", () => {
  test("is the preview and a link that opens a new tab", () => {
    const demo = section(view(), "Демо")!;
    const link = [...demo.querySelectorAll("a")].find((a) => a.textContent === "Открыть демо ↗");
    const preview = demo.querySelector("img")!;

    expect(link?.getAttribute("href")).toBe("https://demo.example.com/shop");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer nofollow ugc");
    expect(preview.getAttribute("src")).toBe(`http://browser.test${MEDIA}/a.webp`);
    expect(preview.getAttribute("width")).toBe("1280");
    expect(preview.getAttribute("height")).toBe("800");
    expect(preview.getAttribute("alt")).toBe("Главный экран");
    expect(preview.hasAttribute("loading")).toBe(false);
    expect(preview.closest("a")).toBeNull();
    expect(demo.textContent).toContain("demo.example.com · откроется в новой вкладке");
    expect(demo.textContent).toContain("Ссылку указал автор, платформа сайт демо не проверяет.");
  });

  test("a preview without a caption has the numbered alt", () => {
    const preview = section(view({ screenshots: [SHOTS[1]] }), "Демо")!.querySelector("img");
    expect(preview?.getAttribute("alt")).toBe("Скриншот 1 проекта «Shop»");
  });

  test("without screenshots shows the host instead of the preview", () => {
    const root = view({ screenshots: [] });
    const demo = section(root, "Демо")!;

    expect(demo.querySelector("img")).toBeNull();
    expect(demo.querySelector("p")?.textContent).toBe("demo.example.com");
    expect(headings(root)).not.toContain("Скриншоты");
  });

  test("shows an IDN host as punycode", () => {
    const demo = section(view({ demo_url: "https://пример.рф/demo", screenshots: [] }), "Демо");
    expect(demo?.textContent).toContain("xn--e1afmkfd.xn--p1ai · откроется");
  });
});

describe("screenshots", () => {
  test("with a demo start from the second one, without repeating the preview", () => {
    const images = [...section(view(), "Скриншоты")!.querySelectorAll("img")];

    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      `http://browser.test${MEDIA}/b.webp`,
      `http://browser.test${MEDIA}/c.webp`,
    ]);
  });

  test("with a demo and one screenshot there is no gallery", () => {
    expect(headings(view({ screenshots: [SHOTS[0]] }))).not.toContain("Скриншоты");
  });

  test("without a demo show all, numbered from one", () => {
    const links = [...section(view({ demo_url: null }), "Скриншоты")!.querySelectorAll("a")];

    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Открыть скриншот 1 в полном размере",
      "Открыть скриншот 2 в полном размере",
      "Открыть скриншот 3 в полном размере",
    ]);
  });

  test("are lazy links to their file with their size, alt and caption", () => {
    const figures = [...section(view(), "Скриншоты")!.querySelectorAll("figure")];
    const [first, second] = figures.map((figure) => figure.querySelector("img")!);

    expect(first.closest("a")?.getAttribute("href")).toBe(`http://browser.test${MEDIA}/b.webp`);
    expect(first.closest("a")?.getAttribute("target")).toBe("_blank");
    expect(first.closest("a")?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(first.getAttribute("loading")).toBe("lazy");
    expect(first.getAttribute("width")).toBe("1024");
    expect(first.getAttribute("height")).toBe("768");
    expect(first.getAttribute("alt")).toBe("Скриншот 2 проекта «Shop»");
    expect(figures[0].querySelector("figcaption")).toBeNull();
    expect(second.getAttribute("alt")).toBe("Отчёт");
    expect(figures[1].querySelector("figcaption")?.textContent).toBe("Отчёт");
  });

  test("one screenshot is one column, two make two from sm", () => {
    const one = section(view({ demo_url: null, screenshots: [SHOTS[0]] }), "Скриншоты");
    const two = section(view({ demo_url: null, screenshots: SHOTS.slice(0, 2) }), "Скриншоты");

    expect(one?.querySelector("ul")?.className).not.toContain("sm:grid-cols-2");
    expect(two?.querySelector("ul")?.className).toContain("sm:grid-cols-2");
  });
});

describe("the GitHub section", () => {
  test("shows the card block without its divider", () => {
    const github = section(view({ github: GITHUB }), "Данные GitHub")!;

    expect(github.textContent).toContain("ann/shop");
    expect(github.textContent).toContain("Источник: GitHub");
    expect(github.innerHTML).not.toContain("border-t-4");
  });

  test("null shows no section", () => {
    expect(headings(view())).not.toContain("Данные GitHub");
  });
});

const README_URL = "https://github.com/ann/shop/blob/main/README.md";

function readme(markdown: string | null) {
  return section(view({ github: GITHUB, readme: { markdown, html_url: README_URL } }), "README")!;
}

function links(root: Element) {
  return [...root.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
}

describe("the README section", () => {
  test("null shows no section and no stub", () => {
    const root = view({ github: GITHUB });

    expect(headings(root)).not.toContain("README");
    expect(root.textContent).not.toContain("README");
  });

  test("names its source and links to the README on GitHub in a new tab", () => {
    const root = readme("Text");
    const link = [...root.querySelectorAll("a")].find((a) => a.textContent === "Открыть README на GitHub ↗")!;

    expect(root.textContent).toContain("Источник: GitHub · текст из репозитория");
    expect(link.getAttribute("href")).toBe(README_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("nofollow ugc noopener noreferrer");
  });

  test("over the limit says so and keeps only the link", () => {
    const root = readme(null);

    expect(root.textContent).toContain("README слишком большой, чтобы показать его здесь.");
    expect(links(root)).toEqual([["Открыть README на GitHub ↗", README_URL]]);
    expect(root.querySelector("article")).toBeNull();
  });

  test("renders GFM: headings shifted under the section, lists, tasks, tables, code", () => {
    const root = readme(
      "# Shop\n## Run\n### Env\n- one\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nnpm test\n```\n~~old~~ `x`",
    );

    expect([...root.querySelectorAll("h3, h4, h5")].map((h) => `${h.tagName} ${h.textContent}`)).toEqual([
      "H3 Shop",
      "H4 Run",
      "H5 Env",
    ]);
    expect(root.querySelector("article h1, article h2")).toBeNull();
    expect(root.querySelectorAll("li")).toHaveLength(2);
    expect(root.querySelector("input[type=checkbox]")).toHaveProperty("disabled", true);
    expect(root.querySelector("table td")?.textContent).toBe("1");
    expect(root.querySelector("pre code")?.textContent).toBe("npm test\n");
    expect(root.querySelector("del")?.textContent).toBe("old");
  });

  test("drops the author's HTML and never renders a script, iframe or event handler", () => {
    const root = readme(
      'Hi <b>bold</b>\n\n<script>alert(1)</script>\n\n<iframe src="https://evil.example"></iframe>\n\n<img src=x onerror="alert(1)">',
    );
    const html = root.innerHTML;

    expect(root.querySelector("script, iframe, img, b, style")).toBeNull();
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("evil.example");
    expect(root.querySelector("article")?.textContent).toContain("Hi bold");
  });

  test("loads no image: an image is a link to it, a badge keeps its own link", () => {
    const root = readme(
      "![Схема](https://img.example/a.png) ![](docs/b.png)\n\n[![CI](https://ci.example/badge.svg)](https://ci.example/run)",
    );

    expect(root.querySelector("img")).toBeNull();
    expect(links(root.querySelector("article")!)).toEqual([
      ["Изображение: Схема ↗", "https://img.example/a.png"],
      ["Изображение ↗", "https://github.com/ann/shop/blob/main/docs/b.png"],
      ["Изображение: CI", "https://ci.example/run"],
    ]);
  });

  test("resolves relative links on GitHub and shows other schemes and anchors as text", () => {
    const root = readme(
      "[setup](docs/setup.md) [site](https://shop.example) [js](javascript:alert(1)) [data](data:text/html,x) [mail](mailto:a@b.c) [top](#top) ![x](javascript:alert(1))",
    );
    const article = root.querySelector("article")!;

    expect(links(article)).toEqual([
      ["setup", "https://github.com/ann/shop/blob/main/docs/setup.md"],
      ["site", "https://shop.example/"],
    ]);
    expect(article.textContent).toContain("js data mail top Изображение: x");
    for (const a of article.querySelectorAll("a")) {
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("nofollow ugc noopener noreferrer");
    }
  });
});
