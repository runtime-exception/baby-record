import { Body, Controller, Get, Module, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { FamilyRequest, recordId } from '../auth/family-scope';
import { FeedingModule } from '../feeding/feeding.module';
import { SupplementModule } from '../supplement/supplement.module';
import { ScheduledTaskDto, ScheduledTaskStatusDto } from './scheduled-task.dto';
import { ScheduledTasksService } from './scheduled-tasks.service';

@Controller('scheduled-tasks')
class ScheduledTasksController {
  constructor(private readonly tasks: ScheduledTasksService) {}

  @Get()
  list(@Req() req: FamilyRequest) { return this.tasks.list(req); }

  @Post()
  create(@Req() req: FamilyRequest, @Body() dto: ScheduledTaskDto) { return this.tasks.create(req, dto); }

  @Get(':id')
  detail(@Req() req: FamilyRequest, @Param('id') id: string) { return this.tasks.detail(req, recordId(id)); }

  @Patch(':id')
  edit(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: ScheduledTaskDto) {
    return this.tasks.edit(req, recordId(id), dto);
  }

  @Patch(':id/status')
  setActive(@Req() req: FamilyRequest, @Param('id') id: string, @Body() dto: ScheduledTaskStatusDto) {
    return this.tasks.setActive(req, recordId(id), dto.active);
  }

  @Get(':id/runs')
  runs(@Req() req: FamilyRequest, @Param('id') id: string, @Query() page: PaginationDto) {
    return this.tasks.runs(req, recordId(id), page);
  }
}

@Module({ imports: [FeedingModule, SupplementModule], controllers: [ScheduledTasksController], providers: [ScheduledTasksService] })
export class ScheduledTasksModule {}
