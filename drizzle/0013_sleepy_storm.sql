CREATE TABLE `mcp_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`key_hash` text NOT NULL,
	`tier` text DEFAULT 'push' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_keys_key_hash_unique` ON `mcp_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `mcp_keys_key_hash_idx` ON `mcp_keys` (`key_hash`);