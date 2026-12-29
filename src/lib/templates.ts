import Handlebars from "handlebars";
import sanitizeHtml from "sanitize-html";
import { convert } from "html-to-text";

export type Token = {
  key: string;
  label: string;
  source: "church" | "member" | "content";
  value: string;
  fallback: string;
  required: boolean;
};

export type Member = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  group: string;
  status: "subscribed" | "unsubscribed" | "inactive";
  custom: Record<string, string>;
};

export type EmailTemplate = { subject: string; body: string };
export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  errors: string[];
};

const engine = Handlebars.create();
const keyPattern =
  /^(church|member|content)\.[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?$/;
const forbiddenSegments = new Set(["__proto__", "prototype", "constructor"]);

export function validTokenKey(key: string): boolean {
  return (
    keyPattern.test(key) &&
    !key.split(".").some((part) => forbiddenSegments.has(part))
  );
}

export function cleanContent(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "em",
      "u",
      "ul",
      "ol",
      "li",
      "a",
      "h2",
      "h3",
      "blockquote",
    ],
    allowedAttributes: { a: ["href", "title"] },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
  });
}

function memberValue(member: Member, key: string): string {
  const builtins: Record<string, string> = {
    "member.first_name": member.firstName,
    "member.last_name": member.lastName,
    "member.email": member.email,
    "member.group": member.group,
  };
  return (
    builtins[key] ?? member.custom[key.replace(/^member\.custom\./, "")] ?? ""
  );
}

export function renderEmail(
  template: EmailTemplate,
  member: Member,
  tokens: Token[],
): RenderedEmail {
  const errors = new Set<string>();
  const registry = new Map(tokens.map((token) => [token.key, token]));

  function substitute(input: string, subject: boolean): string {
    const values: Record<string, string | Handlebars.SafeString> =
      Object.create(null);
    let valueIndex = 0;
    const prepared = input.replace(
      /\{\{([\s\S]*?)\}\}/g,
      (_match, expression: string) => {
        const key = expression.trim();
        const token = registry.get(key);
        if (
          !validTokenKey(key) ||
          !token ||
          !key.startsWith(`${token.source}.`)
        ) {
          errors.add(`Unknown token: ${key}`);
          return "";
        }
        const rawValue =
          token.source === "member" ? memberValue(member, key) : token.value;
        const resolved = rawValue.trim() ? rawValue : token.fallback;
        if (!resolved.trim() && token.required)
          errors.add(`Missing value: ${key}`);
        const placeholder = `value_${valueIndex++}`;
        const content =
          token.source === "content" ? cleanContent(resolved) : resolved;
        values[placeholder] = subject
          ? token.source === "content"
            ? convert(content, { wordwrap: false })
            : content
          : token.source === "content"
            ? new engine.SafeString(content)
            : content;
        return `{{${placeholder}}}`;
      },
    );
    if (/\{\{|\}\}/.test(prepared.replace(/\{\{value_\d+\}\}/g, ""))) {
      errors.add("Malformed token syntax");
      return "";
    }
    return engine.compile(prepared, { strict: true, noEscape: subject })(
      values,
    );
  }

  const subject = substitute(template.subject, true);
  if (/[\r\n]/.test(subject)) errors.add("Subject must be a single line");
  const html = cleanContent(substitute(cleanContent(template.body), false));
  const text = convert(html, { wordwrap: false });
  return { subject, html, text, errors: [...errors] };
}
