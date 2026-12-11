CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `push_history` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_label` text NOT NULL,
	`title` text,
	`summary` text DEFAULT '' NOT NULL,
	`ok` integer NOT NULL,
	`channels` text DEFAULT '[]' NOT NULL,
	`ip` text,
	`user_agent` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_history_user_id_idx` ON `push_history` (`user_id`);--> statement-breakpoint
CREATE INDEX `push_history_created_at_idx` ON `push_history` (`created_at`);