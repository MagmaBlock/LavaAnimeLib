CREATE TABLE `season_vote_ballot` (
	`id` int AUTO_INCREMENT NOT NULL,
	`poll_id` int NOT NULL,
	`user_id` int NOT NULL,
	`remark` varchar(500) NOT NULL DEFAULT '',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `season_vote_ballot_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_season_vote_ballot_poll_user` UNIQUE(`poll_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `season_vote_choice` (
	`id` int AUTO_INCREMENT NOT NULL,
	`poll_id` int NOT NULL,
	`user_id` int NOT NULL,
	`option_id` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `season_vote_choice_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_season_vote_choice_poll_user_option` UNIQUE(`poll_id`,`user_id`,`option_id`)
);
--> statement-breakpoint
CREATE TABLE `season_vote_option` (
	`id` int AUTO_INCREMENT NOT NULL,
	`poll_id` int NOT NULL,
	`bgmid` int NOT NULL,
	`title` varchar(255) NOT NULL,
	`original_title` varchar(255),
	`poster` text,
	`air_date` varchar(16),
	`tags` json NOT NULL,
	`summary` text NOT NULL,
	`platform` varchar(32),
	`hidden` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `season_vote_option_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_season_vote_option_poll_bgmid` UNIQUE(`poll_id`,`bgmid`)
);
--> statement-breakpoint
CREATE TABLE `season_vote_poll` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(200) NOT NULL,
	`season_year` int NOT NULL,
	`season_month` int NOT NULL,
	`description` text NOT NULL,
	`guide_links` json NOT NULL,
	`max_votes` int NOT NULL DEFAULT 10,
	`planned_count` int DEFAULT 30,
	`start_time` timestamp NOT NULL,
	`end_time` timestamp NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'draft',
	`show_on_home` boolean NOT NULL DEFAULT true,
	`show_on_index` boolean NOT NULL DEFAULT true,
	`show_live_votes` boolean NOT NULL DEFAULT true,
	`created_by` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `season_vote_poll_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_season_vote_ballot_poll` ON `season_vote_ballot` (`poll_id`);--> statement-breakpoint
CREATE INDEX `idx_season_vote_choice_poll_option` ON `season_vote_choice` (`poll_id`,`option_id`);--> statement-breakpoint
CREATE INDEX `idx_season_vote_option_poll_sort` ON `season_vote_option` (`poll_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_season_vote_poll_status` ON `season_vote_poll` (`status`,`start_time`);--> statement-breakpoint
CREATE INDEX `idx_season_vote_poll_season` ON `season_vote_poll` (`season_year`,`season_month`);