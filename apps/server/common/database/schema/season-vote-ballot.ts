import {
  mysqlTable,
  int,
  varchar,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const seasonVoteBallot = mysqlTable(
  "season_vote_ballot",
  {
    id: int().notNull().autoincrement().primaryKey(),
    pollId: int("poll_id").notNull(),
    userId: int("user_id").notNull(),
    remark: varchar({ length: 500 }).notNull().default(""),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_season_vote_ballot_poll_user").on(table.pollId, table.userId),
    index("idx_season_vote_ballot_poll").on(table.pollId),
  ]
);
