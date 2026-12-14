import { VaccinationModule } from './modules/vaccination/vaccination.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { validationSchema } from './config/validation';
import { PrismaModule } from './prisma/prisma.module';
import { BabyModule } from './modules/baby/baby.module';
import { FamilyController } from './modules/family/family.controller';
import { FamilyService } from './modules/family/family.service';
import { FeedingModule } from './modules/feeding/feeding.module';
import { DiaperModule } from './modules/diaper/diaper.module';
import { SleepModule } from './modules/sleep/sleep.module';
import { SupplementModule } from './modules/supplement/supplement.module';
import { ActivityModule } from './modules/activity/activity.module';
import { TemperatureModule } from './modules/temperature/temperature.module';
import { RecordModule } from './modules/record/record.module';
import { StatisticsModule } from './modules/statistics/statistics.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { IntervalModule } from './modules/interval/interval.module';
import { ChartModule } from './modules/chart/chart.module';
import { OpenedItemsController } from './modules/opened-items/opened-items.controller';
import { ExpiryNotifier } from './modules/opened-items/expiry-notifier';
import { AuthModule } from './modules/auth/auth.module';
import { GrowthModule } from './modules/growth/growth.module';
import { FoodModule } from './modules/food/food.module';
import { FoodAllergyModule } from './modules/food-allergy/food-allergy.module';
import { ExerciseConfigModule } from './modules/exercise-config/exercise-config.module';
import { SupplementConfigModule } from './modules/supplement-config/supplement-config.module';

import { ScheduledTasksModule } from './modules/scheduled-tasks/scheduled-tasks.module';

@Module({
  controllers: [FamilyController, OpenedItemsController],
  providers: [FamilyService, ExpiryNotifier],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      validationOptions: { allowUnknown: true, abortEarly: false },
    }),
    PrismaModule,
    AuthModule,
    // 基础
    BabyModule,
    // 记录域
    FeedingModule,
    DiaperModule,
    SleepModule,
    SupplementModule,
    ActivityModule,
    TemperatureModule,
    GrowthModule,
    FoodModule,
    SupplementConfigModule,
    ScheduledTasksModule,
    VaccinationModule,
    ExerciseConfigModule,
    FoodAllergyModule,
    // 聚合层
    RecordModule,
    StatisticsModule,
    DashboardModule,
    IntervalModule,
    ChartModule,
  ],
})
export class AppModule {}
