import { ScheduledTaskKind } from '@prisma/client';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class ScheduledTaskDto {
  @IsEnum(ScheduledTaskKind)
  kind: ScheduledTaskKind;

  @IsString()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { message: '请选择有效的每日执行时间' })
  time: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  supplementConfigId?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2147483647, { each: true })
  foodIds?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  amount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  unit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;
}

export class ScheduledTaskStatusDto {
  @IsBoolean()
  active: boolean;
}
