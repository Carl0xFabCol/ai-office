CREATE TABLE IF NOT EXISTS `phases` (
	`workspace_id` text NOT NULL,
	`id` text NOT NULL,
	`project` text NOT NULL,
	`sort_order` integer NOT NULL,
	`name` text NOT NULL,
	`goal` text NOT NULL,
	`conditions` text NOT NULL,
	`status` text NOT NULL,
	`started_at` text,
	`completed_at` text,
	`approved_at` text,
	`approval_requested_at` text,
	PRIMARY KEY(`workspace_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `phases_project_order` ON `phases` (`workspace_id`,`project`,`sort_order`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `roles` (
	`workspace_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`tools` text,
	`model` text,
	`instructions` text NOT NULL,
	`position` integer NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`workspace_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `events_project_ts` ON `events` (`workspace_id`,`project`,`ts`);