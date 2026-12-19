CREATE TABLE `question_bank` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`visibility` text DEFAULT 'private' NOT NULL,
	`grade_level` text DEFAULT '8',
	`topic` text NOT NULL,
	`difficulty` text DEFAULT 'sedang' NOT NULL,
	`question_type` text NOT NULL,
	`prompt` text NOT NULL,
	`options_json` text,
	`answer_key_json` text NOT NULL,
	`points` integer DEFAULT 10 NOT NULL,
	`tags` text DEFAULT '' NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `question_bank_owner_visibility_idx` ON `question_bank` (`owner_id`,`visibility`);--> statement-breakpoint
CREATE INDEX `question_bank_topic_difficulty_type_idx` ON `question_bank` (`topic`,`difficulty`,`question_type`);