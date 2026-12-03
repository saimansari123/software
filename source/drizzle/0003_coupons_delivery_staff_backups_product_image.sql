ALTER TABLE `products` ADD COLUMN `image_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `coupons` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `code` text NOT NULL,
  `kind` text DEFAULT 'percent' NOT NULL,
  `value` integer DEFAULT 0 NOT NULL,
  `min_order` integer DEFAULT 0 NOT NULL,
  `max_discount` integer DEFAULT 0 NOT NULL,
  `usage_limit` integer DEFAULT 0 NOT NULL,
  `used_count` integer DEFAULT 0 NOT NULL,
  `expires_at` text DEFAULT '' NOT NULL,
  `active` integer DEFAULT 1 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coupons_code_unique` ON `coupons` (`code`);
--> statement-breakpoint
CREATE TABLE `delivery_charges` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `city` text NOT NULL,
  `fee` integer DEFAULT 0 NOT NULL,
  `free_above` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_charges_city_unique` ON `delivery_charges` (`city`);
--> statement-breakpoint
CREATE TABLE `staff_members` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `role` text DEFAULT 'Sales' NOT NULL,
  `pin` text DEFAULT '' NOT NULL,
  `active` integer DEFAULT 1 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `backup_snapshots` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `label` text DEFAULT 'Auto backup' NOT NULL,
  `json` text NOT NULL,
  `size_kb` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL
);
