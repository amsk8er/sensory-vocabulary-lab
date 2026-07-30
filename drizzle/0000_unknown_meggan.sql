CREATE TABLE `access_failures` (
	`window_key` text NOT NULL,
	`visitor_hash` text NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`window_key`, `visitor_hash`)
);
--> statement-breakpoint
CREATE TABLE `image_usage` (
	`day` text NOT NULL,
	`scope` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`day`, `scope`)
);
