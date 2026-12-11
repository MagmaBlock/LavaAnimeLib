CREATE TABLE `file_probe` (
	`id` int AUTO_INCREMENT NOT NULL,
	`drive_id` varchar(100) NOT NULL,
	`path` varchar(1024) NOT NULL,
	`size` bigint NOT NULL DEFAULT 0,
	`modified` varchar(64) NOT NULL DEFAULT '',
	`container` varchar(32),
	`duration_ms` int,
	`video` json,
	`audio` json,
	`subtitles` json,
	`status` varchar(16) NOT NULL,
	`engine` varchar(64) NOT NULL,
	`engine_version` varchar(32) NOT NULL,
	`error` text,
	`probed_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `file_probe_id` PRIMARY KEY(`id`),
	CONSTRAINT `uk_file_probe_drive_path` UNIQUE(`drive_id`,`path`)
);
--> statement-breakpoint
CREATE INDEX `idx_file_probe_status` ON `file_probe` (`status`);