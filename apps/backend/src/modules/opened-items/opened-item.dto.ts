import { IsIn, IsInt, IsISO8601, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';

export class OpenedItemDto {
  @IsString() @MaxLength(60) @Matches(/\S/) name!: string;
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/) openedAt!: string;
  @IsInt() @Min(1) @Max(87660) shelfLife!: number;
  @IsIn(['hour', 'day', 'month']) unit!: 'hour' | 'day' | 'month';
}

export class RescheduleDto {
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/) remindAt!: string;
}

export class SubscribeDto {
  @IsString() @MaxLength(200) @Matches(/\S/) templateId!: string;
  @ValidateIf((dto: SubscribeDto) => dto.remindAt !== undefined)
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/) remindAt?: string;
}

export function itemData(dto: OpenedItemDto) {
  const openedAt = new Date(dto.openedAt);
  if (openedAt.getTime() > Date.now()) {
    throw new BusinessException(ErrorCode.PARAM_INVALID, '开封时间不能晚于现在');
  }
  const { shelfLife, unit } = dto;
  const expiresAt = new Date(openedAt);
  if (unit === 'month') {
    if (shelfLife > 1200) throw new BusinessException(ErrorCode.PARAM_INVALID, '保质期限超过范围');
    const day = expiresAt.getDate();
    expiresAt.setDate(1);
    expiresAt.setMonth(expiresAt.getMonth() + shelfLife + 1, 0);
    expiresAt.setDate(Math.min(day, expiresAt.getDate()));
  } else {
    expiresAt.setTime(openedAt.getTime() + shelfLife * (unit === 'day' ? 24 : 1) * 3600000);
  }
  return { name: dto.name.trim(), openedAt, expiresAt, shelfLife, unit };
}
