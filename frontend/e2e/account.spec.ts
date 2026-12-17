import { API, expect, publishProfile, test } from "./fixtures";

test("deleting the account signs out and takes the public page down", async ({ page, user }) => {
  await publishProfile(page.request);
  expect((await page.request.get(`/u/${user.slug}`)).status()).toBe(200);

  await page.goto("/me");
  await page.getByRole("button", { name: "Удалить аккаунт" }).click();
  await page.locator("#account-deletion-login").fill(user.login);
  await page.getByRole("button", { name: "Удалить навсегда" }).click();

  await expect(page).toHaveURL(/\/login/);
  expect((await page.request.get(`${API}/api/v1/auth/me`)).status()).toBe(401);
  expect((await page.request.get(`/u/${user.slug}`)).status()).toBe(404);
});
