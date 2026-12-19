DROP INDEX `idx_user_email` ON `user`;--> statement-breakpoint
ALTER TABLE `user` ADD CONSTRAINT `uq_user_email` UNIQUE(`email`);--> statement-breakpoint
ALTER TABLE `user` ADD CONSTRAINT `uq_user_name` UNIQUE(`name`);