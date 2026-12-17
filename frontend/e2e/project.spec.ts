import { randomUUID } from "node:crypto";

import { expect, feature, publishedProject, publishProfile, test } from "./fixtures";

// 2×2 PNG: the backend re-encodes it to WebP (ADR-0022).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "base64",
);

test("a project made in the form gets its public page with the demo and the screenshot", async ({
  page,
  user,
}) => {
  await publishProfile(page.request, ["PROJECTS"]);

  await page.goto("/me/projects/new");
  await page.getByLabel("Название").fill("E2E проект");
  await page.getByLabel("Коротко о проекте").fill("Проект из e2e-теста");
  await page.getByLabel("Роль").fill("Бэкенд-разработчик");
  await page.getByLabel("Ваш вклад").fill("Всё сам");
  await page.getByLabel("Технологии").fill("Python");
  await page.getByLabel("Технологии").press("Enter");
  await page.getByLabel("Ссылка на демо").fill("https://example.com/demo");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  // A new project moves to its own address.
  await expect(page.getByRole("heading", { name: "Проект", exact: true, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/me\/projects\/[0-9a-f-]{36}$/);

  await page.getByLabel("Файл скриншота").setInputFiles({
    name: "shot.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByText("Скриншот добавлен.")).toBeVisible();

  await page.getByRole("button", { name: "Опубликовать" }).click();
  await expect(page.getByRole("button", { name: "В архив" })).toBeEnabled();

  const id = page.url().split("/").at(-1)!;
  const response = await page.goto(`/u/${user.slug}/projects/${id}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "E2E проект" })).toBeVisible();
  await expect(page.locator('a[href="https://example.com/demo"]').first()).toBeVisible();
  await expect(page.locator('img[src*="/media/projects/"]').first()).toBeVisible();

  // The title on the profile leads to the page.
  await page.goto(`/u/${user.slug}`);
  await expect(page.getByRole("link", { name: "E2E проект" }).first()).toHaveAttribute(
    "href",
    `/u/${user.slug}/projects/${id}`,
  );

  expect((await page.request.get(`/u/${user.slug}/projects/${randomUUID()}`)).status()).toBe(404);
});

test("a fourth featured project is refused by the backend and not offered by the cabinet", async ({
  page,
  user,
}) => {
  await publishProfile(page.request, ["PROJECTS"]);
  const ids = [];
  for (const title of ["Первый", "Второй", "Третий", "Четвёртый"]) {
    ids.push(await publishedProject(page.request, title));
  }
  for (const id of ids.slice(0, 3)) {
    expect((await feature(page.request, id)).status()).toBe(200);
  }
  const fourth = await feature(page.request, ids[3]);
  expect(fourth.status()).toBe(409);
  expect((await fourth.json()).error.code).toBe("FEATURED_LIMIT_REACHED");

  await page.goto("/me/projects");
  await expect(page.getByRole("button", { name: "Сделать главным" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Убрать из главных" })).toHaveCount(3);

  // Not featured is still public.
  await page.goto(`/u/${user.slug}`);
  await expect(page.getByRole("link", { name: "Четвёртый" })).toBeVisible();
});
