DROP INDEX `following_items_digest_queue_idx`;--> statement-breakpoint
ALTER TABLE `following_items` DROP COLUMN `digest_queued_at`;--> statement-breakpoint
ALTER TABLE `followings` DROP COLUMN `digest_enabled`;--> statement-breakpoint
DELETE FROM `app_settings` WHERE `key` IN ('digest_time', 'digest_last_date');
