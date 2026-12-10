CREATE TABLE `rsshub_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`base_url` text NOT NULL,
	`access_key` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE `followings` ADD `rsshub_target` text;--> statement-breakpoint
ALTER TABLE `followings` ADD `rsshub_identifier` text;