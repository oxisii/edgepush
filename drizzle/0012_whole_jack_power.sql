CREATE TABLE `heartbeats` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`cron` text NOT NULL,
	`next_due_at` text NOT NULL,
	`last_ping_at` text,
	`missed_notified_at` text,
	`target_type` text,
	`target_id` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `heartbeats_user_id_idx` ON `heartbeats` (`user_id`);--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`monitor_id` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`status` text DEFAULT 'open' NOT NULL,
	`summary` text,
	`down_notified_at` text,
	`up_notified_at` text,
	`duration_seconds` integer,
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `incidents_monitor_id_idx` ON `incidents` (`monitor_id`);--> statement-breakpoint
CREATE INDEX `incidents_status_idx` ON `incidents` (`status`);--> statement-breakpoint
CREATE TABLE `monitor_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`monitor_id` text NOT NULL,
	`checked_at` text NOT NULL,
	`kind` text DEFAULT 'check' NOT NULL,
	`ok` integer NOT NULL,
	`latency_ms` integer,
	`status_code` integer,
	`detail` text,
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `monitor_checks_monitor_id_idx` ON `monitor_checks` (`monitor_id`);--> statement-breakpoint
CREATE INDEX `monitor_checks_checked_at_idx` ON `monitor_checks` (`checked_at`);--> statement-breakpoint
CREATE TABLE `monitors` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'http' NOT NULL,
	`config` text DEFAULT '{}' NOT NULL,
	`interval_minutes` integer DEFAULT 5 NOT NULL,
	`target_type` text,
	`target_id` text,
	`status` text DEFAULT 'unknown' NOT NULL,
	`pending_recheck_at` text,
	`last_check_at` text,
	`last_status_change_at` text,
	`cert_expiry` text,
	`domain_expiry` text,
	`expiry_checked_at` text,
	`cert_warned_at` text,
	`domain_warned_at` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `monitors_user_id_idx` ON `monitors` (`user_id`);--> statement-breakpoint
CREATE INDEX `monitors_status_idx` ON `monitors` (`status`);--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`secret` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`rule` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `integrations_user_id_idx` ON `integrations` (`user_id`);--> statement-breakpoint
CREATE INDEX `integrations_provider_idx` ON `integrations` (`provider`);--> statement-breakpoint
CREATE TABLE `scheduled_pushes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`fire_at` text NOT NULL,
	`repeat` text DEFAULT 'none' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`sent_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `scheduled_pushes_user_id_idx` ON `scheduled_pushes` (`user_id`);--> statement-breakpoint
CREATE INDEX `scheduled_pushes_status_idx` ON `scheduled_pushes` (`status`);--> statement-breakpoint
CREATE INDEX `scheduled_pushes_fire_at_idx` ON `scheduled_pushes` (`fire_at`);