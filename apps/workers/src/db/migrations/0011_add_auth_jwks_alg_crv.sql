ALTER TABLE "auth_jwks" ADD COLUMN IF NOT EXISTS "alg" text;
--> statement-breakpoint
ALTER TABLE "auth_jwks" ADD COLUMN IF NOT EXISTS "crv" text;
