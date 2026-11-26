import { Router } from "express";
import type { AuditEntry } from "@bizfinder/shared/types";
import { sql } from "@/config/database";
import { permit } from "@/lib/auth";
import { handle, int, queryRecord } from "@/utils/http";

export const auditRouter = Router();

auditRouter.get("/audit", permit("audit.view"), handle(async (req) => {
  const q = queryRecord(req);
  const limit = int(q.limit, 50, 1, 200);
  const page = int(q.page, 1, 1, 100_000);
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const where = sql`TRUE
    ${q.user && /^[0-9a-f-]{36}$/i.test(q.user) ? sql`AND a.user_id = ${q.user}` : sql``}
    ${q.action ? sql`AND a.action LIKE ${q.action.replace(/[%_]/g, "") + "%"}` : sql``}
    ${q.entity ? sql`AND a.entity_type = ${q.entity}` : sql``}
    ${q.q ? sql`AND a.summary ILIKE ${"%" + q.q.replace(/[%_]/g, "") + "%"}` : sql``}
    ${date(q.from) ? sql`AND a.created_at >= ${date(q.from)}::date` : sql``}
    ${date(q.to) ? sql`AND a.created_at < ${date(q.to)}::date + 1` : sql``}`;
  const [rows, [{ n }], actions] = await Promise.all([
    sql<{ id: string; action: string; entity_type: string | null; entity_id: string | null; summary: string | null; details: Record<string, unknown>; user_id: string | null; name: string | null; email: string | null; ip: string | null; created_at: Date }[]>`
      SELECT a.id, a.action, a.entity_type, a.entity_id, a.summary, a.details, a.user_id, u.full_name AS name, u.email, host(a.ip) AS ip, a.created_at
        FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE ${where}
       ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_logs a WHERE ${where}`,
    sql<{ prefix: string }[]>`SELECT DISTINCT split_part(action, '.', 1) AS prefix FROM audit_logs ORDER BY 1`,
  ]);
  const items: AuditEntry[] = rows.map((r) => ({
    id: Number(r.id), action: r.action, entityType: r.entity_type, entityId: r.entity_id, summary: r.summary, details: r.details,
    user: r.user_id ? { id: r.user_id, name: r.name ?? "", email: r.email ?? "" } : null, ip: r.ip, createdAt: r.created_at.toISOString(),
  }));
  return { items, total: n, page, pages: Math.max(1, Math.ceil(n / limit)), areas: actions.map((a) => a.prefix) };
}));
