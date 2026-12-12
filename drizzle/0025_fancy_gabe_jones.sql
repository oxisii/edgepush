ALTER TABLE `monitors` ADD `is_public` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `scheduled_pushes` ADD `attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `scheduled_pushes` ADD `updated_at` text;
UPDATE `monitors` SET `is_public` = 1 WHERE `is_active` = 1;
