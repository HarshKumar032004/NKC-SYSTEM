> Last verified against codebase: 2026-10-15
> Update this file when: a significant architectural choice is made or changed.

# NKC IMS — Architectural Decisions

---

## 1. Why Two Storage Backends?
- **Decision:** Use Supabase Storage for student documents and Cloudflare R2 for system-generated PDFs.
- **Reason:** Supabase Storage is configured with a public bucket and called directly from the frontend (`lib/supabase.ts`) to offload file upload bandwidth from the NestJS server. Cloudflare R2 is used purely server-side for private, system-generated PDFs (receipts, report cards) using the AWS S3 SDK, generating short-lived presigned URLs for secure access.

## 2. Why JTI-based Refresh Token Rotation?
- **Decision:** Refresh tokens use a JWT ID (`jti`) stored in Redis and are invalidated on every use.
- **Reason:** Prevents replay attacks and handles token theft. When a refresh token is used, it is deleted from Redis and a new pair is issued. A stateless approach would not allow revoking specific sessions.

## 3. Why Integer Paise/Cents for Money?
- **Decision:** All monetary values are `Int` in Prisma representing paise/cents.
- **Reason:** Prevents floating-point math errors (e.g., `0.1 + 0.2 = 0.30000000000000004`) which are unacceptable in financial systems. The display logic divides by 100 on the frontend.

## 4. Why PgBouncer in Transaction Mode?
- **Decision:** Postgres connections run through PgBouncer on port 6432 in transaction mode instead of direct connections.
- **Reason:** NestJS/Prisma applications create many short-lived connections, especially in serverless or scaled environments. PgBouncer pools these efficiently. However, transaction mode breaks prepared statements with Prisma unless `pgBouncer=true` is in the connection string, and it breaks schema migrations entirely (which is why `DIRECT_URL` exists for `prisma migrate`).

## 5. Why CASL over Simple RBAC?
- **Decision:** Authorization uses `@casl/ability` dynamically checking `branchId`.
- **Reason:** Simple RBAC ("Is Admin?") cannot express multi-tenant rules ("Is Admin of Branch A"). CASL allows defining attribute-based access control (ABAC) policies dynamically generated per-request based on the user's `branchId`.

## 6. Why Serializable Isolation Level for Payments?
- **Decision:** `POST /fees/.../pay` uses `Prisma.TransactionIsolationLevel.Serializable`.
- **Reason:** Prevents concurrent double-spending or race conditions when two requests try to pay the same installment simultaneously. Serializable ensures the transactions execute sequentially, failing one if a conflict occurs (which is then retried).

## 7. Why Redis for Idempotency?
- **Decision:** Payment endpoints require an `Idempotency-Key` checked against Redis `SETNX`.
- **Reason:** Network drops can cause clients (or frontend interceptors) to retry requests. Idempotency guarantees the user isn't charged twice. Redis provides a fast, atomic lock (`PROCESSING`) and a place to cache the final response without hitting the database again.

## 8. Why Materialized Views for Reports?
- **Decision:** Dashboard KPIs read from `mv_branch_financial_summary` instead of raw tables.
- **Reason:** Aggregating thousands of rows of attendance and payment data on every dashboard load would crash the database under load. Materialized views pre-compute these aggregations, updated hourly in the background.

## 9. Why Append-Only Audit Logs?
- **Decision:** The `audit_logs` table has no `updated_at` column and no endpoints for updating/deleting records.
- **Reason:** To serve as a legally compliant, tamper-evident trail of who did what. If a log could be updated, its utility as an audit trail would be compromised.

## 10. Why HttpOnly Access Tokens over In-Memory?
- **Decision:** The `accessToken` is stored in an `HttpOnly` cookie and extracted by the backend, rather than being stored in memory (Zustand) and attached via `Authorization` header.
- **Reason:** Storing access tokens in memory requires sending them over the wire in JS payloads or keeping them accessible to JS during the session, making them vulnerable to XSS. Moving them to `HttpOnly` cookies eliminates XSS exfiltration risks while `SameSite=Lax` mitigates CSRF.

## 11. Why Explicit Prisma Selects over Interceptor DTOs?
- **Decision:** Sensitive fields (like `aadharNumber`, full `guardians` profiles) are stripped at the Prisma `select` or `map` level in backend services, rather than using NestJS Serialization Interceptors.
- **Reason:** Explicitly defining exactly which fields are sent over the wire prevents accidental data leaks on Next.js Server-to-Client boundaries (where `__NEXT_DATA__` embeds the full JSON). Doing it at the query level is faster and saves database bandwidth compared to fetching everything and stripping it later.

## 12. Why Parameterized $queryRaw with Transaction-Scoped set_config for RLS?
- **Decision:** In `PrismaService`, tenant context (`app.current_branch_id` and `app.bypass_rls`) is passed via parameterized `SELECT set_config(..., true)` using `$queryRaw` executed within the active transaction scope.
- **Reason:** `set_config` is a SELECT expression returning the configured scalar value (not an UPDATE/INSERT row count). Specifying `is_local = true` ensures the GUC parameter is scoped strictly to the current transaction, preventing configuration leakage across pooled PgBouncer connections. Using `$queryRaw` template literals ensures parameterized inputs and closes SQL injection surfaces without altering existing CASL branch isolation or multi-tenancy policies.

## 13. Why Dual-Path Native NestJS Health Probes and Canonical Correlation IDs?
- **Decision:** Health routes (`/health`, `/health/live`, `/health/ready`) are registered natively using `@Controller(['health', 'api/v1/health'])` and excluded from `setGlobalPrefix`. Incoming `x-request-id` headers are validated against `/^[a-zA-Z0-9\-_.:]{1,128}$/` via Fastify `genReqId` (with `requestIdHeader: false`), and `request.id` serves as the single canonical correlation ID across response headers, ALS tenant context, exception payloads, and structured logs.
- **Reason:** Mutating `req.raw.url` in Fastify hooks introduces subtle framework lifecycle side effects. Native multi-prefix routing ensures both Kubernetes container orchestrators (hitting root `/health/*`) and API clients (hitting `/api/v1/health/*`) resolve without HTTP redirects. Enforcing strict character and length validation on incoming `x-request-id` prevents log injection while preserving distributed tracing. The readiness check isolates Postgres and Redis pings with 2000ms timeouts and no-op rejection listeners, preventing unhandled promise rejections and thread blocking during downstream latency spikes.


