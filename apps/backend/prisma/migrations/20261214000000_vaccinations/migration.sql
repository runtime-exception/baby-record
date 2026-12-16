-- CreateTable
CREATE TABLE "vaccination_plan" (
    "id" SERIAL NOT NULL,
    "baby_id" VARCHAR(16) NOT NULL,
    "plan_key" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "program" JSONB NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "vaccination_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vaccination_dose" (
    "id" SERIAL NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "appointment" DATE,
    "administered_at" TIMESTAMPTZ(3),
    "created_time" TIMESTAMPTZ(3),
    "updated_time" TIMESTAMPTZ(3),
    "creator_id" INTEGER,

    CONSTRAINT "vaccination_dose_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vaccination_subscription" (
    "id" SERIAL NOT NULL,
    "dose_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "days_before" INTEGER NOT NULL,
    "target_date" DATE NOT NULL,
    "template_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retry_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vaccination_subscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vaccination_plan_baby_id_plan_key_key" ON "vaccination_plan"("baby_id", "plan_key");

-- CreateIndex
CREATE INDEX "vaccination_dose_administered_at_idx" ON "vaccination_dose"("administered_at");

-- CreateIndex
CREATE UNIQUE INDEX "vaccination_dose_plan_id_number_key" ON "vaccination_dose"("plan_id", "number");

-- CreateIndex
CREATE INDEX "vaccination_subscription_status_retry_at_idx" ON "vaccination_subscription"("status", "retry_at");

-- CreateIndex
CREATE UNIQUE INDEX "vaccination_subscription_dose_id_account_id_days_before_tar_key" ON "vaccination_subscription"("dose_id", "account_id", "days_before", "target_date");

-- AddForeignKey
ALTER TABLE "vaccination_plan" ADD CONSTRAINT "vaccination_plan_baby_id_fkey" FOREIGN KEY ("baby_id") REFERENCES "baby"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_dose" ADD CONSTRAINT "vaccination_dose_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_dose" ADD CONSTRAINT "vaccination_dose_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "vaccination_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_subscription" ADD CONSTRAINT "vaccination_subscription_dose_id_fkey" FOREIGN KEY ("dose_id") REFERENCES "vaccination_dose"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_subscription" ADD CONSTRAINT "vaccination_subscription_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
