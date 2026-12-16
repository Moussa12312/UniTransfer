import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ReportingService } from './reporting.service';

@ApiTags('Tableau de Bord & Rapports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.OPERATOR)
@Controller('dashboard')
export class ReportingController {
  constructor(private readonly service: ReportingService) {}

  @Roles(UserRole.OWNER)
  @Get('owner-summary')
  ownerSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('countryId') countryId?: string,
  ) {
    return this.service.getOwnerDashboardSummary(user.id, { countryId });
  }

  @Roles(UserRole.OPERATOR)
  @Get('operator-summary')
  operatorSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getOperatorHomeSummary(user);
  }

  @Roles(UserRole.OWNER)
  @Get('export/transfers.csv')
  async exportCsv(@Res() res: Response) {
    const csv = await this.service.exportTransfersCsv();
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="unitransfer-transfers.csv"',
    });
    res.send('\uFEFF' + csv);
  }
}
