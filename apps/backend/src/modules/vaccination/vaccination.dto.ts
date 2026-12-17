import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import type { Interval } from './program';

class DoseIntervalDto {
  @IsOptional() @IsInt() @Min(1) @Max(3650) amount?: number;
  @IsOptional() @IsIn(['day', 'week', 'month']) unit?: Interval['unit'];
}

export class CreateVaccinationDto {
  @IsOptional() @IsString() @MaxLength(40) templateKey?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(80) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) doseCount?: number;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) firstDate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(19) @ValidateNested({ each: true })
  @Type(() => DoseIntervalDto) intervals?: DoseIntervalDto[];
}

export class AppointmentDto {
  @ValidateIf((item) => item.date !== null)
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string | null;
}

class PlanAppointmentDto extends AppointmentDto {
  @IsInt() @Min(1) doseId!: number;
}

export class EditVaccinationPlanDto {
  @ValidateIf((_, value) => value !== undefined) @IsInt() @Min(1) @Max(20) doseCount?: number;
  @ValidateIf((_, value) => value !== undefined) @IsInt() @Min(1) @Max(20) originalDoseCount?: number;
  @ValidateIf((_, value) => value !== undefined) @IsArray() @ArrayMaxSize(19)
  @ValidateNested({ each: true }) @Type(() => AppointmentDto) addedAppointments?: AppointmentDto[];
  @IsString() @Matches(/\S/) @MaxLength(80) name!: string;
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PlanAppointmentDto)
  appointments!: PlanAppointmentDto[];
}

export class PauseVaccinationDto {
  @IsBoolean() paused!: boolean;
}

export class AdministerVaccinationDto {
  @IsISO8601({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) administeredAt!: string;
}

export class VaccinationSubscribeDto {
  @IsIn([7, 3, 0]) daysBefore!: 7 | 3 | 0;
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) targetDate!: string;
  @IsString() @Matches(/\S/) @MaxLength(200) templateId!: string;
}

export class VaccinationPreferenceDto {
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() enabled?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() week?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() prepare?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() today?: boolean;
  @ValidateIf((_, value) => value !== undefined) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) time?: string;
}
