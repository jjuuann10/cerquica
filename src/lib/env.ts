import { z } from "zod";

const optionalNonEmpty = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().min(1).optional()
);

const urlWithoutTrailingSlash = z
  .string()
  .url()
  .transform((val) => val.replace(/\/+$/, ""));

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET_NAME: z.string().min(1),
  R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    urlWithoutTrailingSlash.optional()
  ),
  NEXT_PUBLIC_R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    urlWithoutTrailingSlash.optional()
  ),
  SESSION_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().min(32).optional()
  ),
  SENDER_PASSWORD: z.string().min(1),
  FRAME_PAIR_SECRET: z.string().min(4),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: optionalNonEmpty,
  VAPID_PRIVATE_KEY: optionalNonEmpty,
  VAPID_SUBJECT: optionalNonEmpty,
});

const publicEnvSchema = z.object({
  NEXT_PUBLIC_R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    urlWithoutTrailingSlash.optional()
  ),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: optionalNonEmpty,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function getServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  return serverEnvSchema.parse(source);
}

export function getPublicEnv(source: Record<string, string | undefined> = process.env): PublicEnv {
  return publicEnvSchema.parse(source);
}
