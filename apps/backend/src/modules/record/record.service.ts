import type { Program } from '../vaccination/program';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DateRangeUtil } from '../../common/utils/date-range.util';
import { serialize } from '../../common/utils/serializer.util';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';
import {
  FoodAllergyObservations,
  positiveSymptomLabels,
  scoreAllergyObservations,
} from '../food-allergy/allergy-score';

/**
 * 聚合查询：按天 / 按范围返回全部类型记录
 */
@Injectable()
export class RecordService {
  constructor(private readonly prisma: PrismaService) {}

  /** 查询某天全部记录 */
  async findDaily(babyId: string, date: string) {
    if (!date) throw new BusinessException(ErrorCode.PARAM_MISSING, 'date 不能为空');
    const { start, end } = DateRangeUtil.day(date);
    return this.collect(babyId, start, end);
  }

  /** 查询时间范围内全部记录 */
  async findRange(babyId: string, startDate: string, endDate: string) {
    if (!startDate || !endDate) {
      throw new BusinessException(ErrorCode.PARAM_MISSING, 'startDate 与 endDate 不能为空');
    }
    const range = DateRangeUtil.resolve('custom', startDate, endDate);
    return this.collect(babyId, range.start, range.end);
  }

  private async collect(babyId: string, start: Date, end: Date) {
    const includeCreator = {
      creator: { select: { id: true, name: true, role: true } },
    } as const;
    const [feeding, diaper, sleep, supplement, activity, temperature, foodAllergy, growth, vaccination] = await Promise.all([
      this.prisma.feeding.findMany({
        where: { babyId, feedingTime: { gte: start, lte: end } },
        orderBy: { feedingTime: 'desc' },
        include: { ...includeCreator, foods: { include: { food: true } } },
      }),
      this.prisma.diaper.findMany({ where: { babyId, changeTime: { gte: start, lte: end } }, orderBy: { changeTime: 'desc' }, include: includeCreator }),
      this.prisma.sleep.findMany({ where: { babyId, startTime: { gte: start, lte: end } }, orderBy: { startTime: 'desc' }, include: includeCreator }),
      this.prisma.supplement.findMany({ where: { babyId, takeTime: { gte: start, lte: end } }, orderBy: { takeTime: 'desc' }, include: includeCreator }),
      this.prisma.activity.findMany({ where: { babyId, eventTime: { gte: start, lte: end } }, orderBy: { eventTime: 'desc' }, include: includeCreator }),
      this.prisma.temperature.findMany({ where: { babyId, measureTime: { gte: start, lte: end } }, orderBy: { measureTime: 'desc' }, include: includeCreator }),
      this.prisma.foodAllergyRecord.findMany({
        where: { babyId, exposureTime: { gte: start, lte: end } },
        orderBy: { exposureTime: 'desc' },
        include: { ...includeCreator, food: true },
      }),
      this.prisma.growthRecord.findMany({
        where: { babyId, measureTime: { gte: start, lte: end } },
        orderBy: [{ measureTime: 'desc' }, { id: 'desc' }],
        include: includeCreator,
      }),
      this.prisma.vaccinationDose.findMany({
        where: { plan: { babyId }, administeredAt: { gte: start, lte: end } },
        orderBy: { administeredAt: 'desc' },
        include: { ...includeCreator, plan: { select: { id: true, name: true, program: true } } },
      }),
    ]);
    return {
      feeding: serialize(feeding.map((record) => ({
        ...record,
        foods: record.foods.map((item) => item.food),
      }))),
      diaper: serialize(diaper),
      sleep: serialize(sleep.map((record) => ({ ...record, ongoing: record.endTime === null }))),
      supplement: serialize(supplement),
      activity: serialize(activity),
      temperature: serialize(temperature),
      growth: serialize(growth),
      vaccination: serialize(vaccination.map((dose) => ({
        id: dose.id, babyId, createdTime: dose.createdTime, updatedTime: dose.updatedTime, planId: dose.planId, name: dose.plan.name, number: dose.number,
        administeredAt: dose.administeredAt, creator: dose.creator,
        oral: Boolean((dose.plan.program as Program).doses[dose.number - 1]?.oral),
      }))),
      foodAllergy: serialize(
        foodAllergy.map((record) => {
          const observations = record.observations as FoodAllergyObservations;
          return {
            ...record,
            urgent: scoreAllergyObservations(observations).urgent,
            positiveSymptoms: positiveSymptomLabels(observations),
          };
        }),
      ),
    };
  }
}
