import {
  mysqlTable,
  int,
  varchar,
  text,
  timestamp,
  boolean,
  json,
  index,
} from "drizzle-orm/mysql-core";
import type { VoteGuideLink } from "@lavaanime/shared";

export const seasonVotePoll = mysqlTable(
  "season_vote_poll",
  {
    id: int().notNull().autoincrement().primaryKey(),
    title: varchar({ length: 200 }).notNull(),
    seasonYear: int("season_year").notNull(),
    seasonMonth: int("season_month").notNull(),
    description: text().notNull(),
    guideLinks: json("guide_links").$type<VoteGuideLink[]>().notNull(),
    maxVotes: int("max_votes").notNull().default(10),
    plannedCount: int("planned_count").default(30),
    startTime: timestamp("start_time", { mode: "date" }).notNull(),
    endTime: timestamp("end_time", { mode: "date" }).notNull(),
    status: varchar({ length: 16 }).notNull().default("draft"),
    showOnHome: boolean("show_on_home").notNull().default(true),
    showOnIndex: boolean("show_on_index").notNull().default(true),
    showLiveVotes: boolean("show_live_votes").notNull().default(true),
    createdBy: int("created_by").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_season_vote_poll_status").on(table.status, table.startTime),
    index("idx_season_vote_poll_season").on(table.seasonYear, table.seasonMonth),
  ]
);
