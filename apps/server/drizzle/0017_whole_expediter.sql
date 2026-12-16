ALTER TABLE `invite_code` ADD `source` varchar(16) DEFAULT 'admin' NOT NULL;--> statement-breakpoint
ALTER TABLE `invite_code` ADD `revoked_at` timestamp;--> statement-breakpoint
ALTER TABLE `invite_code` ADD `revoked_by` int;--> statement-breakpoint
CREATE INDEX `idx_invite_code_creator` ON `invite_code` (`code_creator`,`create_time`);--> statement-breakpoint
CREATE INDEX `idx_invite_code_user` ON `invite_code` (`code_user`);