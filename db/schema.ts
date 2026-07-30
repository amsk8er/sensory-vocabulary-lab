import { sql } from "drizzle-orm";
import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const imageUsage = sqliteTable(
  "image_usage",
  {
    day: text("day").notNull(),
    scope: text("scope").notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [primaryKey({ columns: [table.day, table.scope] })],
);

export const accessFailures = sqliteTable(
  "access_failures",
  {
    windowKey: text("window_key").notNull(),
    visitorHash: text("visitor_hash").notNull(),
    failures: integer("failures").notNull().default(0),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [primaryKey({ columns: [table.windowKey, table.visitorHash] })],
);
