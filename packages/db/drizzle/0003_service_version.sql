ALTER TABLE `local_services` ADD `version` integer DEFAULT 1 NOT NULL CHECK (`local_services`.`version` >= 1);--> statement-breakpoint
ALTER TABLE `local_services` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `local_services` ADD `write_token` text;
