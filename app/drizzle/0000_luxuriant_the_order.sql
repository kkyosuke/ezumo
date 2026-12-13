CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`is_anonymous` integer DEFAULT false
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`weight_class` text NOT NULL,
	`challenger_id` text NOT NULL,
	`defender_id` text NOT NULL,
	`challenger_user_id` text,
	`defender_user_id` text,
	`winner_side` text NOT NULL,
	`kimarite` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`seed` integer NOT NULL,
	`is_kinboshi` integer DEFAULT false NOT NULL,
	`replay_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`challenger_id`) REFERENCES `rikishi`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`defender_id`) REFERENCES `rikishi`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `matches_challenger_id_idx` ON `matches` (`challenger_id`);--> statement-breakpoint
CREATE INDEX `matches_defender_id_idx` ON `matches` (`defender_id`);--> statement-breakpoint
CREATE INDEX `matches_defender_user_created_idx` ON `matches` (`defender_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `matches_challenger_user_created_idx` ON `matches` (`challenger_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `matches_kinboshi_created_idx` ON `matches` (`is_kinboshi`,`created_at`);--> statement-breakpoint
CREATE TABLE `rikishi` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`name` text NOT NULL,
	`author_name` text NOT NULL,
	`weight_class` text NOT NULL,
	`ink_amount` integer NOT NULL,
	`strokes_json` text NOT NULL,
	`mass_score` integer NOT NULL,
	`stability_score` integer NOT NULL,
	`agility_score` integer NOT NULL,
	`is_npc` integer DEFAULT false NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`current_streak` integer DEFAULT 0 NOT NULL,
	`best_streak` integer DEFAULT 0 NOT NULL,
	`defense_wins` integer DEFAULT 0 NOT NULL,
	`defense_losses` integer DEFAULT 0 NOT NULL,
	`unread_defenses` integer DEFAULT 0 NOT NULL,
	`is_yokozuna` integer DEFAULT false NOT NULL,
	`kinboshi_count` integer DEFAULT 0 NOT NULL,
	`first_defeated_by_match_id` text,
	`first_defeated_by_rikishi_id` text,
	`first_defeated_by_name` text,
	`first_defeated_by_author` text,
	`first_defeated_by_strokes_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rikishi_class_yokozuna_idx` ON `rikishi` (`weight_class`,`is_yokozuna`);--> statement-breakpoint
CREATE INDEX `rikishi_class_banzuke_idx` ON `rikishi` (`weight_class`,`best_streak`,`wins`);--> statement-breakpoint
CREATE INDEX `rikishi_user_created_idx` ON `rikishi` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `yokozuna_history` (
	`id` text PRIMARY KEY NOT NULL,
	`weight_class` text NOT NULL,
	`yokozuna_rikishi_id` text NOT NULL,
	`yokozuna_name` text NOT NULL,
	`yokozuna_author` text NOT NULL,
	`yokozuna_strokes_json` text NOT NULL,
	`peak_streak` integer NOT NULL,
	`defeated_by_match_id` text,
	`defeated_by_rikishi_id` text,
	`defeated_by_name` text,
	`defeated_by_author` text,
	`defeated_by_strokes_json` text,
	`kimarite` text,
	`crowned_at` integer NOT NULL,
	`defeated_at` integer
);
--> statement-breakpoint
CREATE INDEX `yokozuna_history_class_crowned_idx` ON `yokozuna_history` (`weight_class`,`crowned_at`);