CREATE TABLE "opened_item" (
  "id" SERIAL PRIMARY KEY,
  "baby_id" VARCHAR(16) NOT NULL REFERENCES "baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" VARCHAR(60) NOT NULL,
  "opened_at" TIMESTAMPTZ(3) NOT NULL,
  "shelf_life" INTEGER NOT NULL CHECK ("shelf_life" > 0),
  "unit" TEXT NOT NULL CHECK ("unit" IN ('hour', 'day', 'month')),
  "expires_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "opened_item_baby_id_expires_at_idx" ON "opened_item"("baby_id","expires_at");

CREATE TABLE "expiry_subscription" (
  "item_id" INTEGER NOT NULL REFERENCES "opened_item"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "account_id" INTEGER NOT NULL REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "template_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "retry_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("item_id","account_id")
);
CREATE INDEX "expiry_subscription_status_retry_at_idx" ON "expiry_subscription"("status","retry_at");
