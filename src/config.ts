import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "is required (see .env.example)"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Address of the host's proxy, such as "169.254.0.0/16" on Azure. Without it, everyone behind
  // the proxy shares one rate limit. Never trust all: clients could fake their address.
  TRUST_PROXY: z.string().min(1).optional(),
});

export type Config = z.infer<typeof envSchema>;

/** Fails at boot with the variable names only, so values never reach a log. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment. ${problems.join("; ")}`);
  }
  return parsed.data;
}
