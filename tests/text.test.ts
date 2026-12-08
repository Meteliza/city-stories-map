import { describe, expect, it } from "vitest";
import { capitalizeFirstCharacter } from "../src/shared/text";

describe("capitalizeFirstCharacter", () => {
  it("uppercases only the first code point using French locale", () => {
    expect(capitalizeFirstCharacter("maison des Oves")).toBe("Maison des Oves");
    expect(capitalizeFirstCharacter("église")).toBe("Église");
    expect(capitalizeFirstCharacter("œuvre")).toBe("Œuvre");
  });

  it("leaves an empty title unchanged", () => {
    expect(capitalizeFirstCharacter("")).toBe("");
  });
});
