import { API, expect, publishedProject, publishProfile, test } from "./fixtures";

// The views are sent by fetch with keepalive (ADR-0029): run in Chromium and Firefox.
test("a visitor's views reach the owner's analytics; the owner's own are dropped", async ({
  browser,
  page,
  user,
}) => {
  await publishProfile(page.request, ["PROJECTS"]);
  const id = await publishedProject(page.request, "Проект для аналитики");

  // The owner's own view is not counted.
  await page.goto(`/u/${user.slug}`);

  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(`/u/${user.slug}`);
  await visitorPage.goto(`/u/${user.slug}/projects/${id}`);
  await visitorPage.goto("/terms");
  await visitor.close();

  await expect
    .poll(async () => (await (await page.request.get(`${API}/api/v1/analytics/profile`)).json()).totals)
    .toMatchObject({ profile_views: 1, project_views: 1 });

  await page.goto("/me/analytics");
  await expect(
    page.getByRole("listitem").filter({ hasText: "просмотров профиля" }),
  ).toContainText("1");
  await expect(
    page.getByRole("listitem").filter({ hasText: "просмотров проектов" }),
  ).toContainText("1");
});
