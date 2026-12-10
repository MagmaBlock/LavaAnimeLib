CREATE TABLE `email_verification_code` (
	`id` int AUTO_INCREMENT NOT NULL,
	`email` varchar(100) NOT NULL,
	`purpose` varchar(32) NOT NULL,
	`user_id` int,
	`target_email` varchar(100),
	`code_hash` varchar(128) NOT NULL,
	`salt` varchar(32) NOT NULL,
	`attempts` tinyint NOT NULL DEFAULT 0,
	`consumed_at` timestamp,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`request_ip` varchar(64),
	CONSTRAINT `email_verification_code_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `user` ADD `email_verified` tinyint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `email_verified_at` timestamp;--> statement-breakpoint
CREATE INDEX `idx_evc_email_purpose_created` ON `email_verification_code` (`email`,`purpose`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_evc_user_purpose` ON `email_verification_code` (`user_id`,`purpose`);--> statement-breakpoint
CREATE INDEX `idx_evc_created` ON `email_verification_code` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_token_user` ON `token` (`user`);--> statement-breakpoint
CREATE INDEX `idx_user_email` ON `user` (`email`);