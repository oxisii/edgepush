CREATE TABLE `endpoint_channels` (
	`endpoint_id` text NOT NULL,
	`channel_id` text NOT NULL,
	PRIMARY KEY(`endpoint_id`, `channel_id`),
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `endpoint_channels_endpoint_id_idx` ON `endpoint_channels` (`endpoint_id`);--> statement-breakpoint
INSERT INTO "endpoint_channels" ("endpoint_id", "channel_id")
SELECT "e"."id", "e"."channel_id" FROM "endpoints" "e"
WHERE NOT EXISTS (
  SELECT 1 FROM "endpoint_channels" "ec"
  WHERE "ec"."endpoint_id" = "e"."id" AND "ec"."channel_id" = "e"."channel_id"
);
--> statement-breakpoint
INSERT INTO "endpoints" ("id", "name", "status", "user_id", "channel_id", "created_at", "rule")
SELECT
  "g"."id",
  "g"."name",
  "g"."status",
  "g"."user_id",
  (
    SELECT "e"."channel_id" FROM "endpoint_to_group" "etg"
    JOIN "endpoints" "e" ON "e"."id" = "etg"."endpoint_id"
    WHERE "etg"."group_id" = "g"."id"
    ORDER BY "e"."created_at" DESC, "e"."id" LIMIT 1
  ),
  COALESCE(datetime("g"."created_at", 'unixepoch'), CURRENT_TIMESTAMP),
  (
    SELECT "r"."rule" FROM (
      SELECT "e"."rule" AS "rule", COUNT(*) AS "n"
      FROM "endpoint_to_group" "etg"
      JOIN "endpoints" "e" ON "e"."id" = "etg"."endpoint_id"
      WHERE "etg"."group_id" = "g"."id"
      GROUP BY "e"."rule"
    ) "r"
    ORDER BY "r"."n" DESC, "r"."rule" LIMIT 1
  )
FROM "endpoint_groups" "g"
WHERE EXISTS (SELECT 1 FROM "endpoint_to_group" "etg" WHERE "etg"."group_id" = "g"."id")
  AND NOT EXISTS (SELECT 1 FROM "endpoints" "x" WHERE "x"."id" = "g"."id");
--> statement-breakpoint
INSERT OR IGNORE INTO "endpoint_channels" ("endpoint_id", "channel_id")
SELECT "etg"."group_id", "e"."channel_id"
FROM "endpoint_to_group" "etg"
JOIN "endpoints" "e" ON "e"."id" = "etg"."endpoint_id";
