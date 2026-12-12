import { z } from "zod";
import { PH_BOUNDS, REPORT_KINDS, ROLES, SOURCE_KINDS, VERIFICATION } from "./constants";

/** Request schemas used by the API (and by forms in the admin console for instant feedback). */

const trimmed = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => trimmed(max).optional().transform((v) => (v ? v : null));

export const latSchema = z.coerce.number().min(PH_BOUNDS.minLat, "Latitude must be inside the Philippines").max(PH_BOUNDS.maxLat, "Latitude must be inside the Philippines");
export const lonSchema = z.coerce.number().min(PH_BOUNDS.minLon, "Longitude must be inside the Philippines").max(PH_BOUNDS.maxLon, "Longitude must be inside the Philippines");

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password").max(200),
});

/** The six-digit code sent by email. Spaces and dashes typed or pasted with it are ignored. */
export const emailCodeSchema = z.object({
  code: z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from the email")),
});

/** An address for the codes, from someone whose account has none that can receive email. */
export const codeEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(160),
});

export const emailChangeSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(160),
  currentPassword: z.string().min(1, "Enter your current password").max(200),
});

/** Ports a mail server may be reached on: 465 (encrypted from the start), 587 (STARTTLS), 2525 and 25. */
export const SMTP_PORTS = [465, 587, 2525, 25] as const;

/** Settings → Accounts & security → Email codes: the account the emails come from. */
export const emailAccountSchema = z.object({
  user: z.string().trim().toLowerCase().email("Enter the full email address, such as name@gmail.com").max(160),
  /** Empty or left out: keep the saved app password. */
  password: z.string().max(200).optional(),
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, "Enter the mail server's name, such as smtp.gmail.com")
    .optional(),
  port: z
    .number()
    .int()
    .refine((p) => (SMTP_PORTS as readonly number[]).includes(p), "Use port 465, 587, 2525 or 25")
    .optional(),
});

/** Turns sign-in codes and sign-in alerts on or off. */
export const emailSwitchesSchema = z.object({ codes: z.boolean().optional(), alerts: z.boolean().optional() });

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(8, "Use at least 8 characters").max(200),
});

export const poiInputSchema = z.object({
  name: trimmed(200).min(2, "Enter the place's name"),
  altName: optionalText(200),
  subcategoryId: z.coerce.number().int().positive("Choose a category"),
  description: optionalText(2000),
  street: optionalText(200),
  houseNumber: optionalText(60),
  addressFull: optionalText(400),
  postcode: optionalText(10),
  phone: optionalText(120),
  email: z.string().trim().max(160).optional().transform((v) => (v ? v : null)).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address"),
  website: optionalText(300),
  openingHours: optionalText(300),
  lat: latSchema,
  lon: lonSchema,
  status: z.enum(["active", "hidden", "archived"]).optional(),
  reason: optionalText(500),
});
export type PoiInput = z.infer<typeof poiInputSchema>;

export const verifySchema = z.object({
  verification: z.enum(VERIFICATION),
  note: optionalText(500),
});

export const reportSchema = z.object({
  kind: z.enum(REPORT_KINDS),
  message: optionalText(2000),
  proposed: z.record(z.string(), z.unknown()).default({}),
  reporterName: optionalText(120),
  reporterEmail: z.string().trim().max(160).optional().transform((v) => (v ? v.toLowerCase() : null)).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address"),
  /** Honeypot: real visitors never fill this in. */
  website2: z.string().optional(),
});

export const sourceSchema = z.object({
  name: trimmed(120).min(2, "Enter a name"),
  kind: z.enum(SOURCE_KINDS),
  homepageUrl: optionalText(300),
  license: optionalText(120),
  attribution: optionalText(400),
  description: optionalText(1000),
  updateUrl: optionalText(1000),
  isAuthoritative: z.boolean().default(false),
});

export const userInputSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  fullName: trimmed(120).min(2, "Enter the person's name"),
  role: z.enum(ROLES),
  categoryScope: z.array(z.coerce.number().int().positive()).default([]),
  regionScope: z.array(z.string().regex(/^\d{10}$/)).default([]),
});

export const categoryInputSchema = z.object({
  name: trimmed(80).min(2, "Enter a name"),
  short: trimmed(30).min(2, "Enter a short name"),
  description: optionalText(300),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #1C7ED6"),
  icon: trimmed(40).min(1),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(100),
  isActive: z.boolean().default(true),
});

export const subcategoryInputSchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  name: trimmed(80).min(2, "Enter a name"),
  synonyms: z.array(trimmed(60)).default([]),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(100),
  isActive: z.boolean().default(true),
});

export const ruleInputSchema = z.object({
  tagKey: z.string().trim().min(1).max(60).regex(/^[a-z0-9_:]+$/, "Use an OpenStreetMap key such as amenity"),
  tagValue: z.string().trim().min(1).max(80),
  subcategoryId: z.coerce.number().int().positive().nullable(),
  action: z.enum(["include", "exclude"]),
});

/** Flattens zod issues into { field: message } for forms. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    out[key] ??= issue.message;
  }
  return out;
}
