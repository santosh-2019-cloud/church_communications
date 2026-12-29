import { describe, expect, it } from "vitest";
import { tokenSchema } from "./data";
import {
  renderEmail,
  validTokenKey,
  type Member,
  type Token,
} from "./templates";

const member: Member = {
  id: "sample",
  firstName: "Anne & John",
  lastName: "Sample",
  email: "sample@example.org",
  group: "Congregation",
  status: "subscribed",
  custom: {},
};
const tokens: Token[] = [
  {
    key: "member.first_name",
    label: "First name",
    source: "member",
    value: "",
    fallback: "church family",
    required: false,
  },
  {
    key: "church.service_time",
    label: "Service time",
    source: "church",
    value: "Sunday, 10:00 AM",
    fallback: "",
    required: true,
  },
  {
    key: "content.announcements",
    label: "Announcements",
    source: "content",
    value: "<p>Bring a friend.</p><script>alert(1)</script>",
    fallback: "",
    required: true,
  },
];

describe("canonical email renderer", () => {
  it("requires imported custom member fields to use the custom namespace", () => {
    const token = { ...tokens[0], key: "member.ministry" };
    expect(tokenSchema.safeParse(token).success).toBe(false);
    expect(
      tokenSchema.safeParse({ ...token, key: "member.custom.ministry" })
        .success,
    ).toBe(true);
  });
  it("resolves all token types and sanitizes shared content", () => {
    const rendered = renderEmail(
      {
        subject: "Hello {{member.first_name}}",
        body: "<p>{{member.first_name}}: {{church.service_time}}</p>{{content.announcements}}",
      },
      member,
      tokens,
    );
    expect(rendered.errors).toEqual([]);
    expect(rendered.subject).toBe("Hello Anne & John");
    expect(rendered.html).toContain("Anne &amp; John");
    expect(rendered.html).toContain("<p>Bring a friend.</p>");
    expect(rendered.html).not.toContain("script");
  });

  it("uses member fallback", () => {
    expect(
      renderEmail(
        { subject: "Hello {{member.first_name}}", body: "" },
        { ...member, firstName: "" },
        tokens,
      ).subject,
    ).toBe("Hello church family");
  });

  it("blocks unknown tokens, expressions and missing required values", () => {
    expect(
      renderEmail(
        {
          subject: "{{church.unknown}}",
          body: "{{#if member.email}}yes{{/if}}",
        },
        member,
        tokens,
      ).errors.length,
    ).toBeGreaterThan(0);
    expect(
      renderEmail(
        { subject: "{{church.service_time}}", body: "" },
        member,
        tokens.map((token) => ({ ...token, value: "" })),
      ).errors,
    ).toContain("Missing value: church.service_time");
  });

  it("never evaluates inserted text as a template", () => {
    expect(
      renderEmail(
        { subject: "{{member.first_name}}", body: "" },
        { ...member, firstName: "{{church.service_time}}" },
        tokens,
      ).subject,
    ).toBe("{{church.service_time}}");
  });

  it("rejects unsafe keys, raw braces and subject header injection", () => {
    expect(validTokenKey("member.constructor")).toBe(false);
    expect(
      renderEmail(
        { subject: "{{{member.first_name}}}", body: "" },
        member,
        tokens,
      ).errors.length,
    ).toBeGreaterThan(0);
    expect(
      renderEmail(
        { subject: "Hello {{member.first_name", body: "" },
        member,
        tokens,
      ).errors,
    ).toContain("Malformed token syntax");
    expect(
      renderEmail(
        { subject: "{{member.first_name}}", body: "" },
        { ...member, firstName: "Anne\r\nBcc: other@example.org" },
        tokens,
      ).errors,
    ).toContain("Subject must be a single line");
  });

  it("does not render member markup or dangerous content links", () => {
    const rendered = renderEmail(
      {
        subject: "Hello",
        body: '<p>{{member.first_name}}</p><a href="javascript:alert(1)">Link</a>',
      },
      { ...member, firstName: "<img src=x onerror=alert(1)>" },
      tokens,
    );
    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).not.toContain("javascript:");
  });
});
