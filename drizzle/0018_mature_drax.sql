CREATE TABLE `following_channels` (
	`following_id` text NOT NULL,
	`channel_id` text NOT NULL,
	PRIMARY KEY(`following_id`, `channel_id`),
	FOREIGN KEY (`following_id`) REFERENCES `followings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `following_channels_following_id_idx` ON `following_channels` (`following_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `following_channels` (`following_id`, `channel_id`)
SELECT `f`.`id`, `ec`.`channel_id`
FROM `followings` `f`
JOIN `endpoint_channels` `ec` ON `ec`.`endpoint_id` = `f`.`target_id`;
--> statement-breakpoint
INSERT OR IGNORE INTO `following_channels` (`following_id`, `channel_id`)
SELECT `f`.`id`, `e`.`channel_id`
FROM `followings` `f`
JOIN `endpoints` `e` ON `e`.`id` = `f`.`target_id`
WHERE `e`.`channel_id` IS NOT NULL
  AND `e`.`channel_id` != ''
  AND NOT EXISTS (
    SELECT 1 FROM `following_channels` `fc` WHERE `fc`.`following_id` = `f`.`id`
  );
