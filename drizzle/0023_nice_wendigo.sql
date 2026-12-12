CREATE TABLE `channel_key_bindings` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`mcp_key_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mcp_key_id`) REFERENCES `mcp_keys`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `channel_key_bindings_mcp_key_idx` ON `channel_key_bindings` (`mcp_key_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `channel_key_bindings_channel_sender_uidx` ON `channel_key_bindings` (`channel_id`,`sender_id`);