import { sql, type Db } from "@/config/database";
import { getCurrentUser } from "@/lib/auth/session";
import { requestIp, requestUserAgent } from "@/lib/request";

/**
 * Writes an audit log entry for an important action (sign-ins, edits,
 * imports, approvals, exports, settings changes). Never throws: a failed audit
 * write is logged rather than failing the action.
 */
export async function audit(
  action: string,
  entity: { type: string; id?: string | number | null } | null,
  summary: string,
  details: Record<string, unknown> = {},
  opts: { userId?: string | null; db?: Db } = {},
) {
  try {
    const userId = opts.userId !== undefined ? opts.userId : ((await getCurrentUser())?.id ?? null);
    await (opts.db ?? sql)`
      INSERT INTO audit_logs (user_id, action, entity_type, entity_id, summary, details, ip, user_agent)
      VALUES (${userId}, ${action}, ${entity?.type ?? null}, ${entity?.id === undefined || entity?.id === null ? null : String(entity.id)},
              ${summary}, ${sql.json(details as never)}, ${requestIp()}, ${requestUserAgent()})`;
  } catch (err) {
    console.error("[audit] could not record", action, err);
  }
}
