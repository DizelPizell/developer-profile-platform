import { expect, publishedProject, publishProfile, test } from "./fixtures";

test("a saved candidate leaves the recruiter's list when the consent is withdrawn", async ({
  page,
  user,
  recruiterPage,
}) => {
  const name = `Ada ${user.login}`;
  // Not in the catalog: any open profile can be saved.
  await publishProfile(page.request, ["PROJECTS"], name);
  const id = await publishedProject(page.request, "Проект для рекрутера");

  // The developer's cabinet sends a recruiter to their own screen.
  await recruiterPage.goto("/me");
  await expect(recruiterPage).toHaveURL(/\/recruiter$/);
  await recruiterPage.getByRole("button", { name: "Принимаю соглашение" }).click();
  const nobody = recruiterPage.getByRole("heading", { name: "В списке никого нет" });
  await expect(nobody).toBeVisible();

  await recruiterPage.goto(`/u/${user.slug}`);
  await recruiterPage.getByRole("button", { name: "Сохранить", exact: true }).click();
  await recruiterPage.getByRole("link", { name: "В сохранённых" }).click();
  await expect(recruiterPage).toHaveURL(/\/recruiter$/);
  const card = recruiterPage
    .getByRole("list", { name: "Сохранённые кандидаты" })
    .getByRole("listitem")
    .filter({ has: recruiterPage.getByRole("heading", { name, level: 2 }) });
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("link", { name: "Проект для рекрутера" })).toHaveAttribute(
    "href",
    `/u/${user.slug}/projects/${id}`,
  );

  await page.goto("/me");
  await page.getByRole("button", { name: "Отозвать согласие и скрыть профиль" }).click();
  await page.getByRole("button", { name: "Отозвать и скрыть" }).click();
  await expect(page.getByText("Черновик · PRIVATE")).toBeVisible();

  await recruiterPage.reload();
  await expect(nobody).toBeVisible();
  await expect(recruiterPage.getByText(name)).toHaveCount(0);
});
