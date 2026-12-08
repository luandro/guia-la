CREATE TABLE `content_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`destination_id` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`editor` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`route` text,
	`before_summary` text,
	`after_summary` text,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "content_audit_actor" CHECK(length(trim("content_audit"."editor")) > 0 AND length(trim("content_audit"."source")) > 0),
	CONSTRAINT "content_audit_checked_at" CHECK(typeof("content_audit"."checked_at") = 'integer' AND "content_audit"."checked_at" > 0),
	CONSTRAINT "content_audit_occurred_at" CHECK(typeof("content_audit"."occurred_at") = 'integer' AND "content_audit"."occurred_at" > 0),
	CONSTRAINT "content_audit_source_url" CHECK(((lower("content_audit"."source_url") GLOB 'http://*' OR lower("content_audit"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("content_audit"."source_url"), instr(lower("content_audit"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "content_audit_action" CHECK("content_audit"."action" IN ('create', 'update', 'publish', 'unpublish', 'delete')),
	CONSTRAINT "content_audit_entity" CHECK(length(trim("content_audit"."entity_type")) > 0 AND length(trim("content_audit"."entity_id")) > 0)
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
	CONSTRAINT "editor_roles_email_lower" CHECK("editor_roles"."email" = lower("editor_roles"."email") AND "editor_roles"."email" = trim("editor_roles"."email") AND length("editor_roles"."email") > 0)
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
	CONSTRAINT "destinations_flags" CHECK(json_valid("destinations"."flags") AND json_type("destinations"."flags") = 'object'),
	CONSTRAINT "destinations_locales" CHECK(json_valid("destinations"."locales") AND json_type("destinations"."locales") = 'array' AND json_array_length("destinations"."locales") > 0),
	CONSTRAINT "destinations_default_locale" CHECK("destinations"."default_locale" IN ('en', 'pt-BR', 'es', 'fr', 'nl', 'de')),
	CONSTRAINT "destinations_default_in_locales" CHECK(instr("destinations"."locales", '"' || "destinations"."default_locale" || '"') > 0)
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
	CONSTRAINT "media_alt_json" CHECK(json_valid("media"."alt") AND json_type("media"."alt") = 'object'),
	CONSTRAINT "media_provenance_nonempty" CHECK(length(trim("media"."source")) > 0 AND length(trim("media"."license")) > 0),
	CONSTRAINT "media_source_url" CHECK(((lower("media"."source_url") GLOB 'http://*' OR lower("media"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("media"."source_url"), instr(lower("media"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "media_checked_at" CHECK(typeof("media"."checked_at") = 'integer' AND "media"."checked_at" > 0),
	CONSTRAINT "media_status" CHECK("media"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `media_destination_place_idx` ON `media` (`destination_id`,`place_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_destination_id_id` ON `media` (`destination_id`,`id`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text NOT NULL,
	`destination_id` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`destination_id`, `id`),
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_label_json" CHECK(json_valid("categories"."label") AND json_type("categories"."label") = 'object')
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
	CONSTRAINT "places_content_json" CHECK(json_valid("places"."content") AND json_type("places"."content") = 'object'),
	CONSTRAINT "places_lat_lng" CHECK(typeof("places"."lat") IN ('real', 'integer') AND "places"."lat" BETWEEN -90 AND 90 AND typeof("places"."lng") IN ('real', 'integer') AND "places"."lng" BETWEEN -180 AND 180),
	CONSTRAINT "places_provenance_nonempty" CHECK(length(trim("places"."source")) > 0 AND length(trim("places"."license")) > 0),
	CONSTRAINT "places_source_url" CHECK(((lower("places"."source_url") GLOB 'http://*' OR lower("places"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("places"."source_url"), instr(lower("places"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "places_checked_at" CHECK(typeof("places"."checked_at") = 'integer' AND "places"."checked_at" > 0),
	CONSTRAINT "places_status" CHECK("places"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `places_destination_status_idx` ON `places` (`destination_id`,`status`);--> statement-breakpoint
CREATE INDEX `places_destination_category_idx` ON `places` (`destination_id`,`category_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `places_destination_id_id` ON `places` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `places_destination_id_slug` ON `places` (`destination_id`,`slug`);