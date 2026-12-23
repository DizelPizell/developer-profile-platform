import { expect, publishedProject, publishProfile, test } from "./fixtures";

// The catalog holds other people too: every search here is by this user's own name.
test("a profile is in the catalog only while its consent has «Каталог»", async ({ page, user }) => {
  const name = `Ada ${user.login}`;
  const found = `/developers?q=${encodeURIComponent(name)}`;
  const card = page.getByRole("list", { name: "Разработчики" }).getByRole("listitem").filter({
    has: page.getByRole("heading", { name, level: 2 }),
  });
  const nobody = page.getByRole("heading", { name: "Никого не нашлось" });

  await publishProfile(page.request, ["PROJECTS"], name);
  const id = await publishedProject(page.request, "Проект для каталога");

  // Published with a public project, but without the category.
  await page.goto(found);
  await expect(nobody).toBeVisible();

  await page.goto("/me");
  // The hints of the unpublished fields have the same button.
  const consent = page.getByRole("region", { name: "Согласие на распространение" });
  await consent.getByRole("button", { name: "Изменить согласие" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Отметить все заполненные" }).click();
  await expect(dialog.getByLabel("Каталог")).not.toBeChecked();
  await dialog.getByLabel("Каталог").check();
  await dialog.getByRole("button", { name: "Сохранить согласие" }).click();
  await expect(page.getByText("Профиль участвует в каталоге")).toBeVisible();

  // A visitor searches by the name and a technology of the project.
  await page.goto("/developers");
  await page.getByLabel("Имя или заголовок").fill(name);
  await page.getByLabel("Технология").fill("python");
  await page.getByRole("button", { name: "Найти" }).click();
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("link", { name })).toHaveAttribute("href", `/u/${user.slug}`);
  await expect(card.getByRole("link", { name: "Проект для каталога" })).toHaveAttribute(
    "href",
    `/u/${user.slug}/projects/${id}`,
  );

  // A technology that is in no project of theirs.
  await page.goto(`${found}&technology=${user.login}`);
  await expect(nobody).toBeVisible();

  await page.goto("/me");
  await page.getByRole("button", { name: "Отозвать согласие и скрыть профиль" }).click();
  await page.getByRole("button", { name: "Отозвать и скрыть" }).click();
  await expect(page.getByText("Черновик · PRIVATE")).toBeVisible();

  await page.goto(found);
  await expect(nobody).toBeVisible();
});
