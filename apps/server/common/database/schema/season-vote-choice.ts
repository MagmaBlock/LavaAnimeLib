import {
  mysqlTable,
  int,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const seasonVoteChoice = mysqlTable(
  "season_vote_choice",
  {
    id: int().notNull().autoincrement().primaryKey(),
    pollId: int("poll_id").notNull(),
    userId: int("user_id").notNull(),
    optionId: int("option_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_season_vote_choice_poll_user_option").on(
      table.pollId,
      table.userId,
      table.optionId
    ),
    index("idx_season_vote_choice_poll_option").on(table.pollId, table.optionId),
  ]
);
