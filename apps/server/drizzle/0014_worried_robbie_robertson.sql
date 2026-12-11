CREATE TABLE `admin_audit_log` (
	`id` int AUTO_INCREMENT NOT NULL,
	`operator_id` int NOT NULL,
	`action` varchar(32) NOT NULL,
	`target_type` varchar(32) NOT NULL,
	`target_id` int,
	`before_json` text,
	`after_json` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `admin_audit_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_admin_audit_target` ON `admin_audit_log` (`target_type`,`target_id`);--> statement-breakpoint
CREATE INDEX `idx_admin_audit_operator` ON `admin_audit_log` (`operator_id`);--> statement-breakpoint
CREATE INDEX `idx_admin_audit_created` ON `admin_audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_anime_deleted` ON `anime` (`deleted`);