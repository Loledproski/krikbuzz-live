CREATE TABLE "app_meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "balls" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"seq" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"ball_in_over" integer NOT NULL,
	"over_notation" text NOT NULL,
	"is_legal" boolean NOT NULL,
	"batter" text NOT NULL,
	"non_striker" text NOT NULL,
	"bowler" text NOT NULL,
	"runs_batter" integer DEFAULT 0 NOT NULL,
	"runs_extras" integer DEFAULT 0 NOT NULL,
	"extra_type" text DEFAULT 'none' NOT NULL,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"is_wicket" boolean DEFAULT false NOT NULL,
	"wicket_type" text,
	"dismissed_batter" text,
	"fielder" text,
	"event_label" text NOT NULL,
	"score_after_json" jsonb NOT NULL,
	"fact_text" text NOT NULL,
	"commentary" text,
	"commentary_status" text DEFAULT 'pending' NOT NULL,
	"timestamp" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text NOT NULL,
	"role" text DEFAULT 'fan' NOT NULL,
	"text" text NOT NULL,
	"timestamp" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "innings" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"batting_team_code" text NOT NULL,
	"batting_team_name" text NOT NULL,
	"bowling_team_code" text NOT NULL,
	"bowling_team_name" text NOT NULL,
	"runs" integer DEFAULT 0 NOT NULL,
	"wickets" integer DEFAULT 0 NOT NULL,
	"legal_balls" integer DEFAULT 0 NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"extras_json" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "innings_summaries" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"team_name" text NOT NULL,
	"score_line" text NOT NULL,
	"summary" text NOT NULL,
	"highlights_json" jsonb NOT NULL,
	"generated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT 'simulated' NOT NULL,
	"series_id" text,
	"series_name" text,
	"match_number" text,
	"format" text NOT NULL,
	"venue" text NOT NULL,
	"city" text NOT NULL,
	"scheduled_at" text,
	"day_number" integer,
	"session_label" text,
	"total_overs" integer NOT NULL,
	"max_innings" integer DEFAULT 2 NOT NULL,
	"status" text NOT NULL,
	"teams_json" jsonb NOT NULL,
	"toss" text NOT NULL,
	"current_innings" integer DEFAULT 1 NOT NULL,
	"target" integer,
	"result_text" text,
	"simulator_running" boolean DEFAULT false NOT NULL,
	"simulator_interval_ms" integer DEFAULT 2800 NOT NULL,
	"loop_count" integer DEFAULT 1 NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"venue_details_json" jsonb,
	"head_to_head_json" jsonb,
	"is_demo_loop" boolean DEFAULT false NOT NULL,
	"started_at" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"team_code" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"batting_style" text NOT NULL,
	"bowling_style" text NOT NULL,
	"is_captain" boolean DEFAULT false NOT NULL,
	"is_keeper" boolean DEFAULT false NOT NULL,
	"age" integer NOT NULL,
	"matches_played" integer DEFAULT 0 NOT NULL,
	"career_runs" integer DEFAULT 0 NOT NULL,
	"career_avg" real DEFAULT 0 NOT NULL,
	"career_sr" real DEFAULT 0 NOT NULL,
	"career_wickets" integer DEFAULT 0 NOT NULL,
	"career_econ" real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prediction_scores" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"exact_hits" integer DEFAULT 0 NOT NULL,
	"close_hits" integer DEFAULT 0 NOT NULL,
	"misses" integer DEFAULT 0 NOT NULL,
	"total_predictions" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"bucket" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"actual_runs" integer,
	"actual_bucket" text,
	"points_awarded" integer DEFAULT 0 NOT NULL,
	"created_at" text NOT NULL,
	"scored_at" text
);
--> statement-breakpoint
CREATE TABLE "real_match_commentary" (
	"real_match_id" text PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"citations_json" jsonb NOT NULL,
	"source_model" text NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "real_match_sync_state" (
	"source" text PRIMARY KEY NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"quota_info_json" jsonb,
	"match_count" integer DEFAULT 0 NOT NULL,
	"cooldown_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "real_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"series_name" text,
	"match_type" text DEFAULT 'unknown' NOT NULL,
	"phase" text DEFAULT 'upcoming' NOT NULL,
	"status_text" text NOT NULL,
	"venue" text,
	"match_date" text,
	"date_time_gmt" text,
	"match_started" boolean DEFAULT false NOT NULL,
	"match_ended" boolean DEFAULT false NOT NULL,
	"teams_json" jsonb NOT NULL,
	"scores_json" jsonb NOT NULL,
	"capabilities_json" jsonb,
	"summary_commentary" text,
	"citations_json" jsonb NOT NULL,
	"raw_payload_json" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "series" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"format" text NOT NULL,
	"season" text NOT NULL,
	"standings_json" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"uid" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text,
	"role" text DEFAULT 'fan' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings_summaries" ADD CONSTRAINT "innings_summaries_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_series_id_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_scores" ADD CONSTRAINT "prediction_scores_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_scores" ADD CONSTRAINT "prediction_scores_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "real_match_commentary" ADD CONSTRAINT "real_match_commentary_real_match_id_real_matches_id_fk" FOREIGN KEY ("real_match_id") REFERENCES "public"."real_matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "balls_match_seq_uidx" ON "balls" USING btree ("match_id","seq");--> statement-breakpoint
CREATE INDEX "balls_match_innings_over_idx" ON "balls" USING btree ("match_id","innings_number","over_number");--> statement-breakpoint
CREATE INDEX "chat_messages_match_created_idx" ON "chat_messages" USING btree ("match_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "innings_match_num_uidx" ON "innings" USING btree ("match_id","innings_number");--> statement-breakpoint
CREATE UNIQUE INDEX "innings_summaries_match_inn_uidx" ON "innings_summaries" USING btree ("match_id","innings_number");--> statement-breakpoint
CREATE INDEX "matches_status_idx" ON "matches" USING btree ("status");--> statement-breakpoint
CREATE INDEX "matches_category_idx" ON "matches" USING btree ("category");--> statement-breakpoint
CREATE UNIQUE INDEX "players_match_team_name_uidx" ON "players" USING btree ("match_id","team_code","name");--> statement-breakpoint
CREATE UNIQUE INDEX "prediction_scores_match_user_uidx" ON "prediction_scores" USING btree ("match_id","user_id");--> statement-breakpoint
CREATE INDEX "prediction_scores_match_points_idx" ON "prediction_scores" USING btree ("match_id","points");--> statement-breakpoint
CREATE UNIQUE INDEX "predictions_user_match_inn_over_uidx" ON "predictions" USING btree ("match_id","user_id","innings_number","over_number");--> statement-breakpoint
CREATE INDEX "predictions_match_status_idx" ON "predictions" USING btree ("match_id","status");--> statement-breakpoint
CREATE INDEX "real_matches_phase_idx" ON "real_matches" USING btree ("phase");--> statement-breakpoint
CREATE INDEX "real_matches_source_idx" ON "real_matches" USING btree ("source");