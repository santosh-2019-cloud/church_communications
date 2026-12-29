import { parse } from "csv-parse/sync";
import { z } from "zod";
import type { Member } from "./templates";

export type ImportResult = {
  members: Member[];
  errors: string[];
  warnings: string[];
  total: number;
};
const emailSchema = z.email().max(254);
const headerKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

export function parseDirectory(csv: string): ImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const members: Member[] = [];
  const emails = new Set<string>();
  const identifiers = new Set<string>();
  let headers: string[] = [];
  const rows = parse(csv, {
    bom: true,
    skip_empty_lines: true,
    trim: true,
    max_record_size: 20000,
    columns: (columns: string[]) => {
      headers = columns.map(headerKey);
      if (new Set(headers).size !== headers.length)
        throw new Error("Duplicate column names");
      return headers;
    },
  }) as Record<string, string>[];
  if (!headers.includes("email"))
    throw new Error("An email column is required");
  if (rows.length > 1000)
    throw new Error("Import at most 1,000 rows at a time");
  rows.forEach((row, index) => {
    const email = (row.email ?? "").toLowerCase();
    const id = row.member_id || email;
    if (!emailSchema.safeParse(email).success) {
      errors.push(`Row ${index + 2}: invalid email address`);
      return;
    }
    if (emails.has(email) || identifiers.has(id)) {
      errors.push(`Row ${index + 2}: duplicate email or member ID`);
      return;
    }
    if (
      Object.values(row).some((value) => value.length > 500) ||
      id.length > 254
    ) {
      errors.push(`Row ${index + 2}: a field exceeds its length limit`);
      return;
    }
    emails.add(email);
    identifiers.add(id);
    const explicitOptIn = ["yes", "true", "1"].includes(
      (row.email_opt_in ?? "").toLowerCase(),
    );
    const status =
      row.status?.toLowerCase() === "unsubscribed"
        ? "unsubscribed"
        : explicitOptIn &&
            (!row.status || row.status.toLowerCase() === "subscribed")
          ? "subscribed"
          : "inactive";
    if (status === "inactive")
      warnings.push(
        `Row ${index + 2}: inactive; explicit email_opt_in=yes is required`,
      );
    const custom: Record<string, string> = Object.create(null);
    for (const [key, value] of Object.entries(row)) {
      if (
        /^custom_[a-z][a-z0-9_]*$/.test(key) &&
        ![
          "custom_constructor",
          "custom_prototype",
          "custom___proto__",
        ].includes(key)
      )
        custom[key.slice(7)] = value;
    }
    members.push({
      id,
      email,
      firstName: row.first_name ?? "",
      lastName: row.last_name ?? "",
      group: row.group || "Congregation",
      status,
      custom,
    });
  });
  return { members, errors, warnings, total: rows.length };
}

export function mergeDirectory(
  existing: Member[],
  incoming: Member[],
  firstImport = false,
  suppressedEmails: string[] = [],
): Member[] {
  const prior = firstImport ? [] : existing;
  const byEmail = new Map(
    prior.map((member) => [member.email.toLowerCase(), member]),
  );
  const byId = new Map(prior.map((member) => [member.id, member]));
  const merged = incoming.map((member) => {
    const sameEmail = byEmail.get(member.email);
    const sameId = byId.get(member.id);
    const suppressed =
      suppressedEmails.includes(member.email) ||
      sameEmail?.status === "unsubscribed" ||
      sameId?.status === "unsubscribed";
    return {
      ...member,
      status: suppressed
        ? ("unsubscribed" as const)
        : sameId && sameId.email !== member.email
          ? ("inactive" as const)
          : member.status,
    };
  });
  const included = new Set(incoming.map((member) => member.email));
  const ids = new Set(incoming.map((member) => member.id));
  return [
    ...merged,
    ...prior
      .filter((member) => !included.has(member.email) && !ids.has(member.id))
      .map((member) => ({
        ...member,
        status:
          member.status === "unsubscribed"
            ? ("unsubscribed" as const)
            : ("inactive" as const),
      })),
  ];
}
