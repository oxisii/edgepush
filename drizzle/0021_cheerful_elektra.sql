CREATE TABLE `channel_hold_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`user_id` text NOT NULL,
	`event_type` text NOT NULL,
	`payload` text NOT NULL,
	`source` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `channel_hold_queue_channel_id_idx` ON `channel_hold_queue` (`channel_id`);--> statement-breakpoint
ALTER TABLE `channels` ADD `subscribed_events` text;--> statement-breakpoint
ALTER TABLE `channels` ADD `silent_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `silent_start` text;--> statement-breakpoint
ALTER TABLE `channels` ADD `silent_end` text;--> statement-breakpoint
ALTER TABLE `following_items` ADD `digest_queued_at` text;--> statement-breakpoint
CREATE INDEX `following_items_digest_queue_idx` ON `following_items` (`digest_queued_at`);--> statement-breakpoint
ALTER TABLE `followings` ADD `digest_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_history` ADD `event_type` text;