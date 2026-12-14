CREATE TABLE `agent_profiles` (
	`workspace_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`engine` text NOT NULL,
	`model` text NOT NULL,
	`position` integer NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`workspace_id`, `id`)
);
--> statement-breakpoint
ALTER TABLE `roles` ADD `agent_id` text;