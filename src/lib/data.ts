import { z } from "zod";
import { validTokenKey, type Member, type Token } from "./templates";

export const tokenSchema = z
  .object({
    key: z
      .string()
      .max(100)
      .refine(
        validTokenKey,
        "Use a valid church, member, or content token key",
      ),
    label: z.string().trim().min(1).max(80),
    source: z.enum(["church", "member", "content"]),
    value: z.string().max(15000),
    fallback: z.string().max(500),
    required: z.boolean(),
  })
  .refine(
    (token) => token.key.startsWith(`${token.source}.`),
    "Token source must match its key",
  )
  .refine(
    (token) =>
      token.source !== "member" ||
      [
        "member.first_name",
        "member.last_name",
        "member.email",
        "member.group",
      ].includes(token.key) ||
      token.key.startsWith("member.custom."),
    "Custom member fields must use member.custom.field_name",
  );

export const draftSchema = z.object({
  id: z.string().max(100).optional(),
  name: z.string().trim().min(1).max(100),
  subject: z
    .string()
    .max(300)
    .refine((value) => !/[\r\n]/.test(value), "Subject must be a single line"),
  body: z.string().max(30000),
});

export type Draft = z.infer<typeof draftSchema> & {
  id: string;
  updatedAt: string;
};
export type PortalState = {
  version: 1;
  revision: number;
  imported: boolean;
  churchName: string;
  suppressedEmails: string[];
  members: Member[];
  tokens: Token[];
  drafts: Draft[];
};

export function initialState(): PortalState {
  return {
    version: 1,
    revision: 0,
    imported: false,
    churchName: "Our Church",
    suppressedEmails: [],
    members: [
      {
        id: "sample-1",
        firstName: "Grace",
        lastName: "Morgan",
        email: "grace@example.org",
        group: "Congregation",
        status: "subscribed",
        custom: { ministry: "Welcome team" },
      },
      {
        id: "sample-2",
        firstName: "James",
        lastName: "Wilson",
        email: "james@example.org",
        group: "Congregation",
        status: "subscribed",
        custom: { ministry: "Music" },
      },
      {
        id: "sample-3",
        firstName: "Ruth",
        lastName: "Thomas",
        email: "ruth@example.org",
        group: "Families",
        status: "subscribed",
        custom: {},
      },
      {
        id: "sample-4",
        firstName: "",
        lastName: "Sample household",
        email: "household@example.org",
        group: "Families",
        status: "subscribed",
        custom: {},
      },
      {
        id: "sample-5",
        firstName: "Daniel",
        lastName: "Lee",
        email: "daniel@example.org",
        group: "Congregation",
        status: "unsubscribed",
        custom: {},
      },
    ],
    tokens: [
      {
        key: "member.first_name",
        label: "First name",
        source: "member",
        value: "",
        fallback: "church family",
        required: false,
      },
      {
        key: "member.last_name",
        label: "Last name",
        source: "member",
        value: "",
        fallback: "",
        required: false,
      },
      {
        key: "member.group",
        label: "Group",
        source: "member",
        value: "",
        fallback: "Congregation",
        required: false,
      },
      {
        key: "member.custom.ministry",
        label: "Ministry",
        source: "member",
        value: "",
        fallback: "our church community",
        required: false,
      },
      {
        key: "church.name",
        label: "Church name",
        source: "church",
        value: "Our Church",
        fallback: "",
        required: true,
      },
      {
        key: "church.service_time",
        label: "Sunday service",
        source: "church",
        value: "Sunday at 10:00 AM",
        fallback: "",
        required: true,
      },
      {
        key: "church.pastor_name",
        label: "Pastor name",
        source: "church",
        value: "The pastoral team",
        fallback: "",
        required: false,
      },
      {
        key: "content.weekly_announcements",
        label: "Weekly announcements",
        source: "content",
        value:
          "<h3>Around our church</h3><p>Join us for fellowship after Sunday service. Everyone is welcome.</p><p><strong>This week:</strong> Please keep our community and those who care for others in your prayers.</p>",
        fallback: "",
        required: true,
      },
    ],
    drafts: [
      {
        id: "welcome",
        name: "This week at church",
        subject: "A moment to connect | {{church.name}}",
        body: "<p>Dear {{member.first_name}},</p><p>As a new week begins, we look forward to gathering, sharing, and making space for one another.</p><p>We would love to see you <strong>{{church.service_time}}</strong>.</p>{{content.weekly_announcements}}<p>With care,<br>{{church.pastor_name}}<br>{{church.name}}</p>",
        updatedAt: "2026-12-29T12:00:00.000Z",
      },
    ],
  };
}
