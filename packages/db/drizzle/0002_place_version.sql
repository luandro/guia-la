ALTER TABLE `places` ADD `version` integer DEFAULT 1 NOT NULL CHECK (`places`.`version` >= 1);--> statement-breakpoint
ALTER TABLE `places` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `content_audit` ADD `actor_role` text;--> statement-breakpoint
ALTER TABLE `places` ADD `write_token` text;--> statement-breakpoint
ALTER TABLE `content_audit` ADD `write_token` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `content_audit_write_token_idx` ON `content_audit` (`write_token`);
