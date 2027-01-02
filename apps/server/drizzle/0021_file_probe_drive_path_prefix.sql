-- 线上根因：file_index.uk_drive_path 与 file_probe.uk_file_probe_drive_path 均为
-- (drive_id varchar(100), path varchar(1024))，utf8mb4 下索引键长 4496B > InnoDB BTREE 3072B，
-- MariaDB 建表时会把它们自动降级为 USING HASH；InnoDB 的 HASH 索引无法用于 JOIN/点查，
-- 导致编码探测与滴灌查询退化为全表嵌套循环。原有唯一键原样保留，不动唯一约束，
-- 仅补充 255 字符 BTREE 前缀索引（100*4 + 255*4 = 1420B < 3072B）。
-- IF NOT EXISTS 在 MariaDB 10.11 / 11.4 均支持，重复执行安全。
CREATE INDEX IF NOT EXISTS `idx_file_index_drive_path` ON `file_index` (`drive_id`,`path`(255));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_file_probe_drive_path` ON `file_probe` (`drive_id`,`path`(255));
