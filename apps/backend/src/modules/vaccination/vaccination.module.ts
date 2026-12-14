import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { VaccinationController } from './vaccination.controller';
import { VaccinationNotifier } from './vaccination-notifier';
import { VaccinationService } from './vaccination.service';

@Module({
  imports: [AuthModule],
  controllers: [VaccinationController],
  exports: [VaccinationService],
  providers: [VaccinationService, VaccinationNotifier],
})
export class VaccinationModule {}
