import { describe, expect, it } from "vitest";
import { mergeDirectory, parseDirectory } from "./directory";
import { initialState } from "./data";

describe("directory imports", () => {
  it("parses quoted CSV, custom fields and explicit consent", () => {
    const result = parseDirectory(
      'first_name,email,email_opt_in,custom_ministry\n"Anne, Marie",anne@example.org,yes,Music',
    );
    expect(result.errors).toEqual([]);
    expect(result.members[0]).toMatchObject({
      firstName: "Anne, Marie",
      status: "subscribed",
      custom: { ministry: "Music" },
    });
  });
  it("keeps unclear consent inactive and rejects duplicates and invalid addresses", () => {
    const result = parseDirectory(
      "email\na@example.org\na@example.org\nnot-email",
    );
    expect(result.members[0]?.status).toBe("inactive");
    expect(result.errors).toHaveLength(2);
    expect(result.warnings).toHaveLength(1);
  });
  it("preserves opt-outs and marks removed addresses inactive", () => {
    const state = initialState();
    const incoming = parseDirectory(
      "email,email_opt_in\ndaniel@example.org,yes",
    ).members;
    const merged = mergeDirectory(state.members, incoming);
    expect(
      merged.find((member) => member.email === "daniel@example.org")?.status,
    ).toBe("unsubscribed");
    expect(
      merged.find((member) => member.email === "grace@example.org")?.status,
    ).toBe("inactive");
  });
  it("does not transfer permission when a stable ID changes address", () => {
    const member = initialState().members[0]!;
    const merged = mergeDirectory(
      [member],
      [{ ...member, email: "new@example.org" }],
    );
    expect(merged[0]?.status).toBe("inactive");
  });
  it("requires unambiguous headers", () => {
    expect(() => parseDirectory("name\nAnne")).toThrow("email column");
    expect(() =>
      parseDirectory("email,Email\na@example.org,b@example.org"),
    ).toThrow("Duplicate");
  });
});
