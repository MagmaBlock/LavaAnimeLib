ALTER TABLE `file_index` ADD `first_seen_at` timestamp;--> statement-breakpoint
CREATE INDEX `idx_deleted_first_seen` ON `file_index` (`deleted`,`first_seen_at`);