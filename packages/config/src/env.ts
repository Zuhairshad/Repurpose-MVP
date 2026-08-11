import { z } from "zod";

const PublishModeSchema = z.enum(["disabled", "sandbox", "live"]);
const ProductDataSourceSchema = z.enum(["api", "mock"]);

const CoreSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_VERSION: z.string().default("0.0.0"),
  PUBLISH_MODE: PublishModeSchema.default("disabled"),
  PRODUCT_DATA_SOURCE: ProductDataSourceSchema.default("api"),
  SANDBOX_ALLOWLIST_HANDLES: z.string().default(""),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  TOKEN_VAULT_KEY: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
  TOKEN_VAULT_KEY_VERSION: z.coerce.number().int().positive().default(1),
  VERCEL_ENV: z.enum(["development", "preview", "production"]).optional(),
  CI: z.string().optional(),
});

export type Env = z.infer<typeof CoreSchema>;
export type ProductDataSource = z.infer<typeof ProductDataSourceSchema>;

let cached: Env | null = null;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached) return cached;
  const parsed = CoreSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  cached = Object.freeze(parsed.data);
  return cached;
}

export function resetEnvCache(): void {
  cached = null;
}

export function getProductDataSource(
  source: NodeJS.ProcessEnv = process.env,
): ProductDataSource {
  const env = loadEnv(source);
  if (env.NODE_ENV === "production" && env.PRODUCT_DATA_SOURCE === "mock") {
    throw new Error("PRODUCT_DATA_SOURCE=mock is forbidden in production.");
  }
  return env.PRODUCT_DATA_SOURCE;
}

/**
 * Returns the configured token vault key, requiring it in production.
 * Prevents a production deploy without TOKEN_VAULT_KEY from silently
 * degrading token protection until the first OAuth call.
 */
export function getTokenVaultKey(
  source: NodeJS.ProcessEnv = process.env,
): string {
  const env = loadEnv(source);
  if (!env.TOKEN_VAULT_KEY) {
    if (env.NODE_ENV === "production") {
      throw new Error("TOKEN_VAULT_KEY is required in production.");
    }
    throw new Error("TOKEN_VAULT_KEY is not set.");
  }
  return env.TOKEN_VAULT_KEY;
}
