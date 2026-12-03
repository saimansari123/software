CREATE TABLE IF NOT EXISTS `courier_profiles` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `name` text NOT NULL,
  `account_no` text NOT NULL DEFAULT '',
  `api_key` text NOT NULL DEFAULT '',
  `api_secret` text NOT NULL DEFAULT '',
  `api_url` text NOT NULL DEFAULT '',
  `active` integer NOT NULL DEFAULT 1,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `courier_profiles_name_unique` ON `courier_profiles` (`name`);
--> statement-breakpoint
INSERT INTO `courier_profiles` (`name`, `account_no`, `api_key`, `api_secret`, `api_url`, `active`, `created_at`)
SELECT
  (SELECT `value` FROM `settings` WHERE `key` = 'courierApiName'),
  COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'courierAccountNo'), ''),
  COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'courierApiKey'), ''),
  COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'courierApiSecret'), ''),
  COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'courierApiUrl'), ''),
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'courierApiName' AND TRIM(`value`) <> '');
