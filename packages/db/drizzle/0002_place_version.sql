ALTER TABLE `places` ADD `version` integer DEFAULT 1 NOT NULL CHECK (`places`.`version` >= 1);--> statement-breakpoint
ALTER TABLE `places` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `content_audit` ADD `actor_role` text;