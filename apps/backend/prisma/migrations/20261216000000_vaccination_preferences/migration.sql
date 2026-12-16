CREATE TABLE "vaccination_preference" (
    "plan_id" INTEGER NOT NULL REFERENCES "vaccination_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "account_id" INTEGER NOT NULL REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "week" BOOLEAN NOT NULL DEFAULT true,
    "prepare" BOOLEAN NOT NULL DEFAULT true,
    "today" BOOLEAN NOT NULL DEFAULT true,
    "time" VARCHAR(5) NOT NULL DEFAULT '08:00',
    PRIMARY KEY ("plan_id", "account_id")
);

INSERT INTO "vaccination_preference" ("plan_id", "account_id", "enabled")
SELECT DISTINCT d.plan_id, s.account_id, true
FROM vaccination_subscription s JOIN vaccination_dose d ON d.id = s.dose_id
WHERE s.status IN ('PENDING', 'SENDING') AND d.administered_at IS NULL;
