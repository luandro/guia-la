CREATE TABLE `content_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`destination_id` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`editor` text NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `content_audit_destination_checked_idx` ON `content_audit` (`destination_id`,`checked_at`);--> statement-breakpoint
CREATE TABLE `editor_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`destination_id` text NOT NULL,
	`role` text NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "editor_roles_role" CHECK("editor_roles"."role" IN ('editor', 'admin')),
	CONSTRAINT "editor_roles_email_lower" CHECK("editor_roles"."email" = lower("editor_roles"."email") AND length("editor_roles"."email") > 0)
);
--> statement-breakpoint
CREATE INDEX `editor_roles_email_idx` ON `editor_roles` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `editor_roles_destination_id_email` ON `editor_roles` (`destination_id`,`email`);--> statement-breakpoint
CREATE TABLE `migrations_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`hash` text NOT NULL,
	`applied_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `migrations_log_name_unique` ON `migrations_log` (`name`);--> statement-breakpoint
CREATE TABLE `destinations` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`default_locale` text NOT NULL,
	`locales` text NOT NULL,
	`time_zone` text NOT NULL,
	`flags` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	CONSTRAINT "destinations_time_zone_nonempty" CHECK(length(trim("destinations"."time_zone")) > 0),
	CONSTRAINT "destinations_json" CHECK(json_valid("destinations"."locales") AND json_valid("destinations"."flags"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `destinations_slug_unique` ON `destinations` (`slug`);--> statement-breakpoint
CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`place_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`attribution` text NOT NULL,
	`rights_note` text NOT NULL,
	`alt` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_id`,`place_id`) REFERENCES `places`(`destination_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "media_alt_json" CHECK(json_valid("media"."alt")),
	CONSTRAINT "media_provenance_nonempty" CHECK(length(trim("media"."source")) > 0 AND length(trim("media"."source_url")) > 0 AND length(trim("media"."license")) > 0),
	CONSTRAINT "media_status" CHECK("media"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_destination_id_id` ON `media` (`destination_id`,`id`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text NOT NULL,
	`destination_id` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`destination_id`, `id`),
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_label_json" CHECK(json_valid("categories"."label"))
);
--> statement-breakpoint
CREATE TABLE `places` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`slug` text NOT NULL,
	`category_id` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`content` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_id`,`category_id`) REFERENCES `categories`(`destination_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "places_content_json" CHECK(json_valid("places"."content")),
	CONSTRAINT "places_provenance_nonempty" CHECK(length(trim("places"."source")) > 0 AND length(trim("places"."source_url")) > 0 AND length(trim("places"."license")) > 0),
	CONSTRAINT "places_status" CHECK("places"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `places_destination_status_idx` ON `places` (`destination_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `places_destination_id_id` ON `places` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `places_destination_id_slug` ON `places` (`destination_id`,`slug`);