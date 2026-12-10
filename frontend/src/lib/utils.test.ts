import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("joins class names and skips the false ones", () => {
    expect(cn("a", false, "b", null, undefined, "", "c")).toBe("a b c");
  });
});
