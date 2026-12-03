ALTER TABLE `shipments` ADD COLUMN `source` text DEFAULT 'Manual' NOT NULL;
--> statement-breakpoint
UPDATE `shipments` SET `source` = 'Website' WHERE `order_id` IS NOT NULL;
