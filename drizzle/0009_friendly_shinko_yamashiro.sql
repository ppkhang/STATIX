CREATE TABLE "shop_checkout" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"region" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_order" ADD COLUMN "checkout_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_order" ADD COLUMN "cancel_key" text;--> statement-breakpoint
ALTER TABLE "hold" ADD COLUMN "checkout_id" uuid;--> statement-breakpoint
ALTER TABLE "shop_checkout" ADD CONSTRAINT "shop_checkout_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_checkout_id_shop_checkout_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."shop_checkout"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_checkout_id_shop_checkout_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."shop_checkout"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_cancel_key_unique" UNIQUE("cancel_key");