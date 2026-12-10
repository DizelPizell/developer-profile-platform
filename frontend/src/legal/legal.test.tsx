import { readFileSync } from "node:fs";

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { LegalText } from "./legal-text";
import { legalVersions, readLegal } from "./read";
import { DISTRIBUTION_VERSION, TERMS_VERSION } from "./versions";

describe("versions", () => {
  // Another version than the backend's is 409 for everyone: nobody could use the cabinet.
  test.each([
    ["TERMS_VERSION", TERMS_VERSION],
    ["DISTRIBUTION_VERSION", DISTRIBUTION_VERSION],
  ])("%s equals the one of the backend", (name, version) => {
    const service = readFileSync("../backend/app/consent/service.py", "utf8");
    expect(new RegExp(`^${name} = "(.+)"`, "m").exec(service)?.[1]).toBe(version);
  });

  test("the current versions have a text", () => {
    expect(legalVersions("terms")).toContain(TERMS_VERSION);
    expect(legalVersions("distribution")).toContain(DISTRIBUTION_VERSION);
  });
});

describe("LegalText", () => {
  test.each(
    (["terms", "distribution"] as const).flatMap((name) =>
      legalVersions(name).map((version) => [name, version] as const),
    ),
  )("renders %s version %s", (name, version) => {
    render(<LegalText source={readLegal(name, version)} heading="h2" />);
    expect(screen.getAllByRole("heading", { level: 2 }).length).toBeGreaterThan(3);
  });

  test("headings, lists and paragraphs as text, without the title; CRLF is the same", () => {
    const { container } = render(
      <LegalText source={"# Title\r\n\r\n## One\r\n\r\n<b>x</b>\r\n\r\n- a\r\n- b\r\n"} heading="h3" />,
    );

    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("One");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["a", "b"]);
    expect(container.querySelector("p")?.textContent).toBe("<b>x</b>");
    expect(container.textContent).not.toContain("Title");
  });

  test.each(["### deep", "**bold**", "[a](b)", "1. one", "| a |", "`code`"])(
    "throws for %s",
    (source) => {
      expect(() => LegalText({ source, heading: "h2" })).toThrow("Unsupported Markdown");
    },
  );
});
