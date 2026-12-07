-- CreateEnum
CREATE TYPE "ScheduledTaskKind" AS ENUM ('SUPPLEMENT', 'COMPLEMENTARY_FOOD');

-- CreateEnum
CREATE TYPE "ScheduledTaskResult" AS ENUM ('SUCCEEDED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "scheduled_task" (
    "id" SERIAL NOT NULL,
    "baby_id" VARCHAR(16) NOT NULL,
    "creator_account_id" INTEGER NOT NULL,
    "creator_id" INTEGER NOT NULL,
    "kind" "ScheduledTaskKind" NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "label" TEXT NOT NULL,
    "supplement_config_id" INTEGER,
    "food_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "amount" TEXT,
    "unit" TEXT,
    "remark" TEXT,
    "next_run_at" TIMESTAMPTZ(3),
    "pause_reason" TEXT,

    CONSTRAINT "scheduled_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_task_run" (
    "task_id" INTEGER NOT NULL,
    "local_date" VARCHAR(10) NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL,
    "result" "ScheduledTaskResult" NOT NULL,
    "reason" TEXT,
    "record_id" INTEGER,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "scheduled_task_run_pkey" PRIMARY KEY ("task_id","local_date")
);

-- CreateIndex
CREATE INDEX "scheduled_task_baby_id_idx" ON "scheduled_task"("baby_id");

-- CreateIndex
CREATE INDEX "scheduled_task_next_run_at_id_idx" ON "scheduled_task"("next_run_at", "id");

-- AddForeignKey
ALTER TABLE "scheduled_task" ADD CONSTRAINT "scheduled_task_baby_id_fkey" FOREIGN KEY ("baby_id") REFERENCES "baby"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_task" ADD CONSTRAINT "scheduled_task_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_task_run" ADD CONSTRAINT "scheduled_task_run_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "scheduled_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
