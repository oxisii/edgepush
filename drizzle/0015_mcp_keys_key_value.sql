PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_mcp_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`key_value` text,
	`key_hash` text,
	`tier` text DEFAULT 'push' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_mcp_keys`("id", "name", "key_value", "key_hash", "tier", "enabled", "created_at") SELECT "id", "name", NULL, "key_hash", "tier", "enabled", "created_at" FROM `mcp_keys`;--> statement-breakpoint
DROP TABLE `mcp_keys`;--> statement-breakpoint
ALTER TABLE `__new_mcp_keys` RENAME TO `mcp_keys`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_keys_key_hash_unique` ON `mcp_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `mcp_keys_key_hash_idx` ON `mcp_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `mcp_keys_key_value_idx` ON `mcp_keys` (`key_value`);