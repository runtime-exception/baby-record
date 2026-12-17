import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { recordId, type FamilyRequest } from '../auth/family-scope';
import { AdministerVaccinationDto, AppointmentDto, CreateVaccinationDto, EditVaccinationPlanDto, PauseVaccinationDto, VaccinationPreferenceDto, VaccinationSubscribeDto } from './vaccination.dto';
import { VaccinationService } from './vaccination.service';

@Controller('vaccinations')
export class VaccinationController {
  constructor(private readonly service: VaccinationService) {}

  @Get('templates')
  templates() { return this.service.templates(); }

  @Get()
  list(@Req() req: FamilyRequest) { return this.service.list(req); }

  @Post()
  create(@Req() req: FamilyRequest, @Body() dto: CreateVaccinationDto) { return this.service.create(req, dto); }

  @Patch(':id/plan')
  editPlan(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: EditVaccinationPlanDto) {
    return this.service.editPlan(req, recordId(id), dto);
  }

  @Delete(':id')
  deletePlan(@Req() req: FamilyRequest, @Param('id') id: string) {
    return this.service.deletePlan(req, recordId(id));
  }

  @Patch(':id')
  pause(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: PauseVaccinationDto) {
    return this.service.pause(req, recordId(id), dto.paused);
  }

  @Patch(':id/reminders')
  preferences(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: VaccinationPreferenceDto) {
    return this.service.preferences(req, recordId(id), dto);
  }

  @Patch('doses/:id/appointment')
  appointment(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: AppointmentDto) {
    return this.service.appointment(req, recordId(id), dto.date);
  }

  @Post('doses/:id')
  record(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: AdministerVaccinationDto) {
    return this.service.record(req, recordId(id), 'create', dto.administeredAt);
  }

  @Patch('doses/:id')
  edit(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: AdministerVaccinationDto) {
    return this.service.record(req, recordId(id), 'edit', dto.administeredAt);
  }

  @Delete('doses/:id')
  remove(@Req() req: FamilyRequest, @Param('id') id: string) {
    return this.service.record(req, recordId(id), 'remove');
  }

  @Post('doses/:id/subscribe')
  subscribe(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: VaccinationSubscribeDto) {
    return this.service.subscribe(req, recordId(id), dto);
  }
}
