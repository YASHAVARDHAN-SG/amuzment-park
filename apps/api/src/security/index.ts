import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import cors, { type CorsOptions } from "cors";
import express, {
  type Express,
  type Request,
  type RequestHandler,
  type Router
} from "express";
import { rateLimit, type Options as RateLimitOptions } from "express-rate-limit";
import { z } from "zod";

export const inviteCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254)
});

export const inviteAcceptSchema = z.object({
  inviteToken: z.string().trim().min(32).max(512),
  password: z.string().min(10).max(72)
});

export const inviteIdSchema = z.object({
  id: z.string().uuid()
});

export const entryValidationSchema = z.object({
  token: z.string().uuid()
});

export interface SecurityDbClient {
  query<Row = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<{
    rows: Row[];
    rowCount: number | null;
  }>;
}

export interface SecurityDb extends SecurityDbClient {
  inTransaction<T>(operation: (client: SecurityDbClient) => Promise<T>): Promise<T>;
}

export interface SecurityRouterOptions {
  db: SecurityDb;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  hashPassword(password: string): Promise<string>;
  createToken(claims: { sub: string; email: string; role: "visitor" | "operator" | "admin" }): string;
}

export function parseWebOrigins(value: string | undefined, fallback = "http://localhost:5500"): string[] {
  const source = value?.trim() || fallback;
  const origins = source
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .filter((origin) => {
      try {
        const parsed = new URL(origin);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    });
  return origins.length ? origins : [fallback];
}

export function createCorsMiddleware(webOrigin = process.env.WEB_ORIGIN): RequestHandler {
  const allowed = new Set(parseWebOrigins(webOrigin));
  const options: CorsOptions = {
    origin(origin, callback) {
      if (!origin || allowed.has(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    }
  };
  return cors(options);
}

export function configureTrustProxy(app: Express, value = process.env.TRUST_PROXY): boolean {
  if (value === "true" || /^\d+$/.test(value?.trim() ?? "")) {
    const hops = value === "true" ? 1 : Number(value);
    if (Number.isInteger(hops) && hops >= 1 && hops <= 10) {
      app.set("trust proxy", hops);
      return true;
    }
  }
  app.set("trust proxy", false);
  return false;
}

export function createAuthRateLimit(
  message = "Too many sign-in attempts. Please wait and try again."
): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message }
  } satisfies Partial<RateLimitOptions>);
}

export function getOptionalHelmetMiddleware(): RequestHandler {
  let helmetMiddleware: RequestHandler | undefined;
  let attempted = false;
  const require = createRequire(import.meta.url);

  return (req, res, next) => {
    if (helmetMiddleware) {
      helmetMiddleware(req, res, next);
      return;
    }
    if (!attempted) {
      attempted = true;
      try {
        const installed = require("helmet") as
          | RequestHandler
          | { default?: RequestHandler; helmet?: RequestHandler };
        const candidate = typeof installed === "function"
          ? installed
          : installed.default ?? installed.helmet;
        if (typeof candidate === "function") {
          const helmetFactory = candidate as unknown as () => RequestHandler;
          helmetMiddleware = helmetFactory();
          helmetMiddleware(req, res, next);
          return;
        }
      } catch (error) {
        if (!isOptionalDependencyMissing(error, "helmet")) throw error;
      }
    }
    next();
  };
}

function isOptionalDependencyMissing(error: unknown, packageName: string): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return code === "MODULE_NOT_FOUND" &&
    (error.message.includes(`'${packageName}'`) || error.message.includes(`"${packageName}"`));
}

export async function recordAudit(
  db: SecurityDbClient,
  input: {
    actorUserId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
    requestId?: string | null;
    ipAddress?: string | null;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs
       (id, actor_user_id, action, entity_type, entity_id, details, request_id, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::inet)`,
    [
      randomUUID(),
      input.actorUserId,
      input.action,
      input.entityType,
      input.entityId ?? null,
      JSON.stringify(input.details ?? {}),
      input.requestId ?? null,
      input.ipAddress ?? null
    ]
  );
}

export function getRequestAuditContext(req: Request): {
  requestId: string | null;
  ipAddress: string | null;
} {
  const requestIdHeader = req.header("x-request-id");
  const requestId = requestIdHeader && requestIdHeader.length <= 128 ? requestIdHeader : null;
  return { requestId, ipAddress: req.ip || null };
}

export function createSecurityRouter(options: SecurityRouterOptions): Router {
  const router = express.Router();
  const onboardingLimit = createAuthRateLimit("Too many operator invitation attempts. Please wait and try again.");

  router.post(
    "/staff/operators/invitations",
    onboardingLimit,
    options.requireAuth,
    options.requireAdmin,
    async (req, res, next) => {
      const input = inviteCreateSchema.safeParse(req.body);
      if (!input.success) {
        res.status(400).json({ error: "Enter a name and valid email." });
        return;
      }
      try {
        const email = input.data.email.toLowerCase();
        const duplicate = await options.db.query<{ id: string }>(
          `SELECT id FROM users WHERE lower(email) = $1
           UNION
           SELECT id FROM operator_invitations WHERE lower(email) = $1 AND status = 'pending'
           LIMIT 1`,
          [email]
        );
        if (duplicate.rows[0]) {
          res.status(409).json({ error: "An account or pending invitation already exists for that email." });
          return;
        }

        const inviteToken = randomBytes(32).toString("base64url");
        const tokenHash = createHash("sha256").update(inviteToken).digest("hex");
        const id = randomUUID();
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await options.db.query(
          `INSERT INTO operator_invitations
             (id, name, email, token_hash, status, invited_by, expires_at)
           VALUES ($1, $2, $3, $4, 'pending', $5, $6)`,
          [id, input.data.name, email, tokenHash, req.auth?.sub ?? null, expiresAt]
        );
        const auditContext = getRequestAuditContext(req);
        await recordAudit(options.db, {
          actorUserId: req.auth?.sub ?? null,
          action: "operator.invitation.created",
          entityType: "operator_invitation",
          entityId: id,
          details: { email },
          ...auditContext
        });
        res.status(201).json({ invitationId: id, inviteToken, expiresAt: expiresAt.toISOString() });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/auth/operator/invitations/accept", onboardingLimit, async (req, res, next) => {
    const input = inviteAcceptSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter a valid invitation token and password." });
      return;
    }
    try {
      const tokenHash = createHash("sha256").update(input.data.inviteToken).digest("hex");
      const result = await options.db.inTransaction(async (client) => {
        const invitation = await client.query<{
          id: string;
          name: string;
          email: string;
          status: string;
          expires_at: Date;
        }>(
          `SELECT id, name, email, status, expires_at
           FROM operator_invitations
           WHERE token_hash = $1
           FOR UPDATE`,
          [tokenHash]
        );
        const row = invitation.rows[0];
        if (!row) return { status: 401, error: "This invitation is invalid." } as const;
        if (row.status !== "pending") return { status: 409, error: "This invitation is no longer available." } as const;
        if (row.expires_at <= new Date()) {
          await client.query(
            `UPDATE operator_invitations SET status = 'expired' WHERE id = $1`,
            [row.id]
          );
          return { status: 409, error: "This invitation has expired." } as const;
        }

        const existing = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE lower(email) = $1",
          [row.email.toLowerCase()]
        );
        if (existing.rows[0]) return { status: 409, error: "An account already exists for this email." } as const;

        const passwordHash = await options.hashPassword(input.data.password);
        const created = await client.query<{ id: string; name: string; email: string; role: "operator" }>(
          `INSERT INTO users (id, name, email, password_hash, role)
           VALUES ($1, $2, $3, $4, 'operator')
           RETURNING id, name, email, role`,
          [randomUUID(), row.name, row.email.toLowerCase(), passwordHash]
        );
        const operator = created.rows[0];
        if (!operator) throw new Error("Operator account creation returned no user");

        await client.query(
          `UPDATE operator_invitations
           SET status = 'accepted', accepted_user_id = $2, accepted_at = NOW()
           WHERE id = $1`,
          [row.id, operator.id]
        );
        return { status: 201, operator, invitationId: row.id } as const;
      });

      if (result.status !== 201) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      await recordAudit(options.db, {
        actorUserId: result.operator.id,
        action: "operator.invitation.accepted",
        entityType: "operator_invitation",
        entityId: result.invitationId,
        details: {},
        ...getRequestAuditContext(req)
      });
      const token = options.createToken({
        sub: result.operator.id,
        email: result.operator.email,
        role: "operator"
      });
      res.status(201).json({
        token,
        user: { id: result.operator.id, name: result.operator.name, email: result.operator.email, role: "operator" }
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete(
    "/staff/operators/invitations/:id",
    onboardingLimit,
    options.requireAuth,
    options.requireAdmin,
    async (req, res, next) => {
      const input = inviteIdSchema.safeParse({ id: req.params.id });
      if (!input.success) {
        res.status(400).json({ error: "Invitation ID must be a valid UUID." });
        return;
      }
      try {
        const revoked = await options.db.query<{ id: string }>(
          `UPDATE operator_invitations
           SET status = 'revoked', revoked_at = NOW()
           WHERE id = $1 AND status = 'pending'
           RETURNING id`,
          [input.data.id]
        );
        if (!revoked.rows[0]) {
          res.status(404).json({ error: "Invitation was not found or is already accepted or revoked." });
          return;
        }
        await recordAudit(options.db, {
          actorUserId: req.auth?.sub ?? null,
          action: "operator.invitation.revoked",
          entityType: "operator_invitation",
          entityId: input.data.id,
          details: {},
          ...getRequestAuditContext(req)
        });
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
