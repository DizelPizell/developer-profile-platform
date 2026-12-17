import { acceptTerms, expect, test } from "./fixtures";

test("publish with a consent shows only the consented data; withdrawal hides the page", async ({
  page,
  user,
}) => {
  await acceptTerms(page.request);
  await page.goto("/me");
  await page.getByLabel("Отображаемое имя").fill("Ada E2E");
  await page.getByLabel("Заголовок").fill("Разработчик для e2e");
  await page.getByLabel("О себе").fill("Текст, который не входит в согласие");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();

  // Still PRIVATE: the real status code of the page.
  expect((await page.request.get(`/u/${user.slug}`)).status()).toBe(404);

  await page.getByRole("button", { name: "Опубликовать" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("О себе")).not.toBeChecked();
  await dialog.getByLabel("Не устанавливаю ограничений").check();
  await dialog.getByRole("button", { name: "Дать согласие и опубликовать" }).click();
  await expect(page.getByText("В сети · PUBLISHED")).toBeVisible();

  const response = await page.goto(`/u/${user.slug}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Ada E2E" })).toBeVisible();
  await expect(page.getByText("Разработчик для e2e")).toBeVisible();
  await expect(page.getByText("Условия распространения")).toBeVisible();
  await expect(page.getByText("Текст, который не входит в согласие")).toHaveCount(0);

  // The address is lowercased with a permanent redirect.
  const upper = await page.request.get(`/u/${user.slug.toUpperCase()}`, { maxRedirects: 0 });
  expect(upper.status()).toBe(308);
  expect(upper.headers()["location"]).toContain(`/u/${user.slug}`);

  await page.goto("/me");
  await page.getByRole("button", { name: "Отозвать согласие и скрыть профиль" }).click();
  await page.getByRole("button", { name: "Отозвать и скрыть" }).click();
  await expect(page.getByText("Черновик · PRIVATE")).toBeVisible();
  expect((await page.request.get(`/u/${user.slug}`)).status()).toBe(404);
});
