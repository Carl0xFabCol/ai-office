CREATE TABLE `agents` (
	`workspace_id` text NOT NULL,
	`session_id` text NOT NULL,
	`id` text NOT NULL,
	`parent_id` text,
	`type` text,
	`role` text,
	`status` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`last_event_at` text NOT NULL,
	PRIMARY KEY(`workspace_id`, `session_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `events` (
	`workspace_id` text NOT NULL,
	`id` text NOT NULL,
	`ts` text NOT NULL,
	`source` text NOT NULL,
	`provider` text NOT NULL,
	`project` text NOT NULL,
	`session_id` text NOT NULL,
	`agent_id` text,
	`agent_parent` text,
	`agent_type` text,
	`agent_role` text,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`status` text NOT NULL,
	`tokens_in` integer,
	`tokens_out` integer,
	`cache_read` integer,
	`cache_write` integer,
	`usd` real,
	`duration_ms` integer,
	`model` text,
	PRIMARY KEY(`workspace_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `events_session_ts` ON `events` (`workspace_id`,`session_id`,`ts`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`workspace_id` text NOT NULL,
	`id` text NOT NULL,
	`project` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`started_at` text NOT NULL,
	`ended_at` text,
	`last_event_at` text NOT NULL,
	PRIMARY KEY(`workspace_id`, `id`)
);
