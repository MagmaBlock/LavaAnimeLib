CREATE TABLE `presence_snapshot` (
	`id` int AUTO_INCREMENT NOT NULL,
	`recorded_at` timestamp NOT NULL DEFAULT (now()),
	`total_online` int NOT NULL DEFAULT 0,
	`logged_in_users` int NOT NULL DEFAULT 0,
	`guests` int NOT NULL DEFAULT 0,
	`playing_users` int NOT NULL DEFAULT 0,
	`active_animes` int NOT NULL DEFAULT 0,
	CONSTRAINT `presence_snapshot_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_presence_snapshot_recorded` ON `presence_snapshot` (`recorded_at`);