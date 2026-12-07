import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { instant, isHttpUrl, isInstant } from "./columns";
import { destinationId } from "./destinations";

/** Cloudflare Access authenticates; this table says who may edit which destination. */
export const editorRoles = sqliteTable(
  "editor_roles",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    destinationId: destinationId(),
    role: text("role", { enum: ["editor", "admin"] }).notNull(),
  },
  (t) => [
    unique("editor_roles_destination_id_email").on(t.destinationId, t.email),
    index("editor_roles_email_idx").on(t.email),
    check("editor_roles_role", sql`${t.role} IN ('editor', 'admin')`),
    check(
      "editor_roles_email_lower",
      sql`${t.email} = lower(${t.email}) AND ${t.email} = trim(${t.email}) AND length(${t.email}) > 0`,
    ),
  ],
);

export const contentAudit = sqliteTable(
  "content_audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    destinationId: destinationId(),
    source: text("source").notNull(),
    sourceUrl: text("source_url").notNull(),
    checkedAt: instant("checked_at").notNull(),
    /**
     * Who changed the content. Until the owner approves storing an editor
     * identity (approval-list item 13) the repository writes a fixed marker
     * here and the principal's role in actor_role; nothing else identifies
     * the editor.
     */
    editor: text("editor").notNull(),
    /** The role the principal held for the destination (editor or admin). */
    actorRole: text("actor_role"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action", {
      enum: ["create", "update", "publish", "unpublish", "delete"],
    }).notNull(),
    /** When the change happened (UTC instant); checked_at is when the source was checked. */
    occurredAt: instant("occurred_at").notNull(),
    /** Which route made the change, and short before/after summaries (nullable). */
    route: text("route"),
    beforeSummary: text("before_summary"),
    afterSummary: text("after_summary"),
    /** The token of the place write this row audits: the batch guard matches on it (07-6a round 3). */
    writeToken: text("write_token"),
  },
  (t) => [
    index("content_audit_destination_checked_idx").on(
      t.destinationId,
      t.checkedAt,
    ),
    // The batch guard reads this write's audit row by token (round 4). SQLite
    // allows many NULLs here, so legacy rows without a token stay fine.
    uniqueIndex("content_audit_write_token_idx").on(t.writeToken),
    check(
      "content_audit_actor",
      sql`length(trim(${t.editor})) > 0 AND length(trim(${t.source})) > 0`,
    ),
    check("content_audit_checked_at", isInstant(t.checkedAt)),
    check("content_audit_occurred_at", isInstant(t.occurredAt)),
    check("content_audit_source_url", isHttpUrl(t.sourceUrl)),
    check(
      "content_audit_action",
      sql`${t.action} IN ('create', 'update', 'publish', 'unpublish', 'delete')`,
    ),
    check(
      "content_audit_entity",
      sql`length(trim(${t.entityType})) > 0 AND length(trim(${t.entityId})) > 0`,
    ),
  ],
);

/** Not tenant-owned: records which migrations ran, system-wide. */
export const migrationsLog = sqliteTable("migrations_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  hash: text("hash").notNull(),
  appliedAt: instant("applied_at").notNull(),
});
