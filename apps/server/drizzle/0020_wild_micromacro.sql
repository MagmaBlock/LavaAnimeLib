ALTER TABLE `season_vote_option` MODIFY COLUMN `bgmid` int;--> statement-breakpoint
ALTER TABLE `season_vote_option` ADD `admin_note` varchar(500) DEFAULT '' NOT NULL;