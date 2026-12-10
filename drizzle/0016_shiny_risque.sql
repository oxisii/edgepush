CREATE TABLE `following_items` (
	`id` text PRIMARY KEY NOT NULL,
	`following_id` text NOT NULL,
	`item_id` text NOT NULL,
	`title` text,
	`url` text,
	`published_at` text,
	`seen_at` text NOT NULL,
	`pushed_at` text,
	FOREIGN KEY (`following_id`) REFERENCES `followings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `following_items_following_id_idx` ON `following_items` (`following_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `following_items_following_item_unique` ON `following_items` (`following_id`,`item_id`);--> statement-breakpoint
CREATE TABLE `followings` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`source_url` text NOT NULL,
	`source_label` text NOT NULL,
	`target_id` text NOT NULL,
	`notify` integer DEFAULT true NOT NULL,
	`include_prerelease` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`last_checked_at` text,
	`last_pushed_at` text,
	`etag` text,
	`last_modified` text,
	`latest_item_title` text,
	`latest_item_url` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `followings_user_id_idx` ON `followings` (`user_id`);--> statement-breakpoint
CREATE INDEX `followings_status_idx` ON `followings` (`status`);