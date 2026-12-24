import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

import PrivacyPage from "./page";

test("every purpose names the data, the basis, the place and the term (ADR-0031)", () => {
  render(<PrivacyPage />);

  const section = screen.getByRole("region", { name: "Цели, основания и сроки" });
  const purposes = within(section).getAllByRole("listitem");
  expect(purposes).toHaveLength(8);
  for (const purpose of purposes) {
    const names = [...purpose.querySelectorAll("dt")].map((name) => name.textContent);
    expect(names).toEqual(["Данные", "Основание", "Где", "Срок"]);
  }
});

test("says what stays after the deletion and for how long", () => {
  render(<PrivacyPage />);

  const text = screen.getByRole("region", { name: "Удаление аккаунта" }).textContent;
  expect(text).toContain("резервные копии — до 30 дней");
  expect(text).toContain("3 года, без данных профиля");
  expect(document.body.textContent).not.toContain("6 месяцев");
});

test("says who sees the catalog, what is searched and how to leave it", () => {
  render(<PrivacyPage />);

  const text = screen.getByRole("region", { name: "Что видят другие" }).textContent;
  expect(text).toContain("Каталог открыт всем без входа");
  expect(text).toContain("по отображаемому имени и заголовку");
  expect(text).toContain("снимите отметку «Каталог»");
  expect(screen.getByRole("link", { name: "каталоге разработчиков" }).getAttribute("href")).toBe(
    "/developers",
  );
});

test("says what is kept about a recruiter and what a developer should know", () => {
  render(<PrivacyPage />);

  const text = (name: string) => screen.getByRole("region", { name }).textContent;
  expect(text("Что мы храним")).toContain("Из Яндекса при входе: id и логин.");
  expect(text("Что видят другие")).toContain("он пропадёт из всех списков");
  expect(text("Удаление аккаунта")).toContain("список сохранённых кандидатов");
  expect(
    screen.getByRole("link", { name: "настройках Яндекс ID" }).getAttribute("href"),
  ).toBe("https://id.yandex.ru/personal/data-access");
});

test("links the terms and the text of the consent", () => {
  render(<PrivacyPage />);

  const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
  expect(href("пользовательского соглашения")).toBe("/terms");
  expect(href("согласие на распространение")).toBe("/consent/2");
});
