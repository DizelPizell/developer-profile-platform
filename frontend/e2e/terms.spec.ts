import { expect, test } from "./fixtures";

test("the cabinet opens only after the terms are accepted", async ({ page, user }) => {
  await page.goto("/me");
  const accept = page.getByRole("button", { name: "Принимаю соглашение" });
  await expect(accept).toBeVisible();
  await expect(page.getByLabel("Отображаемое имя")).toHaveCount(0);

  await accept.click();
  await expect(page.getByLabel("Отображаемое имя")).toBeVisible();
  await expect(page.getByText(`/u/${user.slug}`)).toBeVisible();
});
