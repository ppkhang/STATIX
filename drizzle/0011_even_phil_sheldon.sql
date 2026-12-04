ALTER TABLE "drop_run" ADD COLUMN "kind" text DEFAULT 'drop' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "drop_run_one_catalog" ON "drop_run" USING btree ("kind") WHERE "drop_run"."kind" = 'catalog';--> statement-breakpoint
ALTER TABLE "drop_run" ADD CONSTRAINT "drop_run_kind" CHECK ("drop_run"."kind" in ('drop', 'catalog'));