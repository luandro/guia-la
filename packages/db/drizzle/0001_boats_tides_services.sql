CREATE TABLE `guides` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`slug` text NOT NULL,
	`content` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "guides_content_json" CHECK(json_valid("guides"."content") AND json_type("guides"."content") = 'object'),
	CONSTRAINT "guides_provenance_nonempty" CHECK(length(trim("guides"."source")) > 0 AND length(trim("guides"."license")) > 0),
	CONSTRAINT "guides_source_url" CHECK(((lower("guides"."source_url") GLOB 'http://*' OR lower("guides"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("guides"."source_url"), instr(lower("guides"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "guides_checked_at" CHECK(typeof("guides"."checked_at") = 'integer' AND "guides"."checked_at" > 0),
	CONSTRAINT "guides_status" CHECK("guides"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `guides_destination_status_idx` ON `guides` (`destination_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `guides_destination_id_id` ON `guides` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `guides_destination_id_slug` ON `guides` (`destination_id`,`slug`);--> statement-breakpoint
CREATE TABLE `local_services` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`slug` text NOT NULL,
	`place_id` text NOT NULL,
	`content` text NOT NULL,
	`contact_phone` text,
	`contact_email` text,
	`contact_consent` integer NOT NULL,
	`publish_contact` integer NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_id`,`place_id`) REFERENCES `places`(`destination_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "local_services_content_json" CHECK(json_valid("local_services"."content") AND json_type("local_services"."content") = 'object'),
	CONSTRAINT "local_services_consent_flags" CHECK("local_services"."contact_consent" IN (0, 1) AND "local_services"."publish_contact" IN (0, 1)),
	CONSTRAINT "local_services_contact_consent" CHECK("local_services"."publish_contact" = 0 OR "local_services"."contact_consent" = 1),
	CONSTRAINT "local_services_provenance_nonempty" CHECK(length(trim("local_services"."source")) > 0 AND length(trim("local_services"."license")) > 0),
	CONSTRAINT "local_services_source_url" CHECK(((lower("local_services"."source_url") GLOB 'http://*' OR lower("local_services"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("local_services"."source_url"), instr(lower("local_services"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "local_services_checked_at" CHECK(typeof("local_services"."checked_at") = 'integer' AND "local_services"."checked_at" > 0),
	CONSTRAINT "local_services_status" CHECK("local_services"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `local_services_destination_place_idx` ON `local_services` (`destination_id`,`place_id`);--> statement-breakpoint
CREATE INDEX `local_services_destination_status_idx` ON `local_services` (`destination_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `local_services_destination_id_id` ON `local_services` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `local_services_destination_id_slug` ON `local_services` (`destination_id`,`slug`);--> statement-breakpoint
CREATE TABLE `trails` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`slug` text NOT NULL,
	`content` text NOT NULL,
	`distance_m` integer,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "trails_content_json" CHECK(json_valid("trails"."content") AND json_type("trails"."content") = 'object'),
	CONSTRAINT "trails_distance_m" CHECK("trails"."distance_m" IS NULL OR (typeof("trails"."distance_m") = 'integer' AND "trails"."distance_m" > 0)),
	CONSTRAINT "trails_provenance_nonempty" CHECK(length(trim("trails"."source")) > 0 AND length(trim("trails"."license")) > 0),
	CONSTRAINT "trails_source_url" CHECK(((lower("trails"."source_url") GLOB 'http://*' OR lower("trails"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("trails"."source_url"), instr(lower("trails"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "trails_checked_at" CHECK(typeof("trails"."checked_at") = 'integer' AND "trails"."checked_at" > 0),
	CONSTRAINT "trails_status" CHECK("trails"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `trails_destination_status_idx` ON `trails` (`destination_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `trails_destination_id_id` ON `trails` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trails_destination_id_slug` ON `trails` (`destination_id`,`slug`);--> statement-breakpoint
CREATE TABLE `boat_schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`route_from` text NOT NULL,
	`route_to` text NOT NULL,
	`operator` text NOT NULL,
	`days_of_week` integer NOT NULL,
	`departures` text NOT NULL,
	`exceptions` text DEFAULT '[]' NOT NULL,
	`valid_from` text NOT NULL,
	`valid_until` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`checked_at` integer NOT NULL,
	`license` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "boat_schedules_days_of_week" CHECK(typeof("boat_schedules"."days_of_week") = 'integer' AND "boat_schedules"."days_of_week" BETWEEN 1 AND 127),
	CONSTRAINT "boat_schedules_names" CHECK(length(trim("boat_schedules"."route_from")) > 0 AND length(trim("boat_schedules"."route_to")) > 0 AND length(trim("boat_schedules"."operator")) > 0),
	CONSTRAINT "boat_schedules_departures" CHECK(json_valid("boat_schedules"."departures") AND json_type("boat_schedules"."departures") = 'array'),
	CONSTRAINT "boat_schedules_exceptions" CHECK(json_valid("boat_schedules"."exceptions") AND json_type("boat_schedules"."exceptions") = 'array'),
	CONSTRAINT "boat_schedules_valid_from" CHECK(typeof("boat_schedules"."valid_from") = 'text' AND "boat_schedules"."valid_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("boat_schedules"."valid_from") IS "boat_schedules"."valid_from"),
	CONSTRAINT "boat_schedules_valid_until" CHECK(typeof("boat_schedules"."valid_until") = 'text' AND "boat_schedules"."valid_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("boat_schedules"."valid_until") IS "boat_schedules"."valid_until"),
	CONSTRAINT "boat_schedules_window" CHECK("boat_schedules"."valid_until" >= "boat_schedules"."valid_from"),
	CONSTRAINT "boat_schedules_provenance_nonempty" CHECK(length(trim("boat_schedules"."source")) > 0 AND length(trim("boat_schedules"."license")) > 0),
	CONSTRAINT "boat_schedules_source_url" CHECK(((lower("boat_schedules"."source_url") GLOB 'http://*' OR lower("boat_schedules"."source_url") GLOB 'https://*') AND (substr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[^]:/?#[@.-]*' OR substr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) GLOB '[[]?*]*') AND substr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), instr(substr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/'), 1, instr(replace(replace(substr(lower("boat_schedules"."source_url"), instr(lower("boat_schedules"."source_url"), '//') + 2), '?', '/'), '#', '/') || '/', '/') - 1), '@') + 1) NOT GLOB '*@*')),
	CONSTRAINT "boat_schedules_checked_at" CHECK(typeof("boat_schedules"."checked_at") = 'integer' AND "boat_schedules"."checked_at" > 0),
	CONSTRAINT "boat_schedules_status" CHECK("boat_schedules"."status" IN ('draft', 'published'))
);
--> statement-breakpoint
CREATE INDEX `boat_schedules_destination_status_idx` ON `boat_schedules` (`destination_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `boat_schedules_destination_id_id` ON `boat_schedules` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `boat_schedules_route_start` ON `boat_schedules` (`destination_id`,`route_from`,`route_to`,`operator`,`valid_from`);--> statement-breakpoint
CREATE TABLE `tide_fetch_status` (
	`destination_id` text NOT NULL,
	`source` text NOT NULL,
	`last_attempt_at` integer NOT NULL,
	`last_success_at` integer,
	`status` text NOT NULL,
	`failure_reason` text,
	PRIMARY KEY(`destination_id`, `source`),
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tide_fetch_status_source" CHECK(length(trim("tide_fetch_status"."source")) > 0),
	CONSTRAINT "tide_fetch_status_status" CHECK("tide_fetch_status"."status" IN ('ok', 'failed', 'stale')),
	CONSTRAINT "tide_fetch_status_last_attempt_at" CHECK(typeof("tide_fetch_status"."last_attempt_at") = 'integer' AND "tide_fetch_status"."last_attempt_at" > 0),
	CONSTRAINT "tide_fetch_status_last_success_at" CHECK("tide_fetch_status"."last_success_at" IS NULL OR (typeof("tide_fetch_status"."last_success_at") = 'integer' AND "tide_fetch_status"."last_success_at" > 0)),
	CONSTRAINT "tide_fetch_status_success_not_after_attempt" CHECK("tide_fetch_status"."last_success_at" IS NULL OR "tide_fetch_status"."last_success_at" <= "tide_fetch_status"."last_attempt_at"),
	CONSTRAINT "tide_fetch_status_ok_has_success" CHECK("tide_fetch_status"."status" <> 'ok' OR "tide_fetch_status"."last_success_at" IS "tide_fetch_status"."last_attempt_at"),
	CONSTRAINT "tide_fetch_status_failed_has_reason" CHECK("tide_fetch_status"."status" <> 'failed' OR coalesce(length(trim("tide_fetch_status"."failure_reason")), 0) > 0)
);
--> statement-breakpoint
CREATE TABLE `tide_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`destination_id` text NOT NULL,
	`station_id` text NOT NULL,
	`source` text NOT NULL,
	`fetched_at` integer NOT NULL,
	`valid_from` integer NOT NULL,
	`valid_until` integer NOT NULL,
	`points` text NOT NULL,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tide_observations_source_station" CHECK(length(trim("tide_observations"."source")) > 0 AND length(trim("tide_observations"."station_id")) > 0),
	CONSTRAINT "tide_observations_fetched_at" CHECK(typeof("tide_observations"."fetched_at") = 'integer' AND "tide_observations"."fetched_at" > 0),
	CONSTRAINT "tide_observations_valid_from" CHECK(typeof("tide_observations"."valid_from") = 'integer' AND "tide_observations"."valid_from" > 0),
	CONSTRAINT "tide_observations_valid_until" CHECK(typeof("tide_observations"."valid_until") = 'integer' AND "tide_observations"."valid_until" > 0),
	CONSTRAINT "tide_observations_window" CHECK("tide_observations"."valid_until" >= "tide_observations"."valid_from"),
	CONSTRAINT "tide_observations_points" CHECK(json_valid("tide_observations"."points") AND json_type("tide_observations"."points") = 'array' AND json_array_length("tide_observations"."points") > 0 AND json_type("tide_observations"."points", '$[0]') IS 'object')
);
--> statement-breakpoint
CREATE INDEX `tide_observations_destination_station_idx` ON `tide_observations` (`destination_id`,`station_id`,`valid_from`);--> statement-breakpoint
CREATE UNIQUE INDEX `tide_observations_destination_id_id` ON `tide_observations` (`destination_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tide_observations_series` ON `tide_observations` (`destination_id`,`station_id`,`valid_from`);