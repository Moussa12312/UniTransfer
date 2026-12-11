import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CorridorStatus, UserRole } from '@prisma/client';
import {
  createAgencySchema,
  createCorridorSchema,
  createCountrySchema,
  createCurrencySchema,
  createPaymentMethodSchema,
} from '@unitransfer/shared';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { validateWithZod } from '../../common/utils/zod.util';
import { ConfigGeoService } from './config-geo.service';

@ApiTags('Configuration Dynamique')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('config')
export class ConfigGeoController {
  constructor(private readonly service: ConfigGeoService) {}

  @Get('currencies')
  listCurrencies() {
    return this.service.listCurrencies();
  }

  @Roles(UserRole.OWNER)
  @Post('currencies')
  createCurrency(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createCurrency(validateWithZod(createCurrencySchema, body), user);
  }

  @Get('countries')
  listCountries(@Query('activeOnly') activeOnly?: string) {
    return this.service.listCountries(activeOnly === 'true');
  }

  @Roles(UserRole.OWNER)
  @Post('countries')
  createCountry(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createCountry(validateWithZod(createCountrySchema, body), user);
  }

  @Roles(UserRole.OWNER)
  @Patch('countries/:id/status')
  toggleCountry(
    @Param('id') id: string,
    @Body('isActive') isActive: boolean,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.toggleCountry(id, Boolean(isActive), user);
  }

  @Get('agencies')
  listAgencies(@Query('countryId') countryId?: string) {
    return this.service.listAgencies(countryId);
  }

  @Roles(UserRole.OWNER)
  @Post('agencies')
  createAgency(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createAgency(validateWithZod(createAgencySchema, body), user);
  }

  @Get('payment-methods')
  listPaymentMethods(
    @CurrentUser() user: AuthenticatedUser,
    @Query('countryId') countryId?: string,
    @Query('currencyCode') currencyCode?: string,
  ) {
    return this.service.listPaymentMethods(user, { countryId, currencyCode });
  }

  @Roles(UserRole.OWNER)
  @Post('payment-methods')
  createPaymentMethod(
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.createPaymentMethod(
      validateWithZod(createPaymentMethodSchema, body),
      user,
    );
  }

  @Roles(UserRole.OWNER)
  @Patch('payment-methods/:id')
  updatePaymentMethod(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      isActive?: boolean;
      alwaysRequireProof?: boolean;
      proofThresholdMinor?: string;
      providerName?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updatePaymentMethod(id, body, user);
  }

  @Get('corridors')
  listCorridors(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listCorridors(user);
  }

  @Roles(UserRole.OWNER)
  @Post('corridors')
  createCorridor(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createCorridor(validateWithZod(createCorridorSchema, body), user);
  }

  @Roles(UserRole.OWNER)
  @Post('corridors/:id/rate')
  updateRate(
    @Param('id') id: string,
    @Body('rate') rate: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorRate(id, rate, user);
  }

  @Roles(UserRole.OWNER)
  @Post('corridors/:id/fees')
  updateFees(
    @Param('id') id: string,
    @Body()
    body: {
      feeFixedOriginMinor: string;
      feePercentBps: number;
      commissionFixedOriginMinor: string;
      commissionPercentBps: number;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorFees(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Patch('corridors/:id/status')
  updateCorridorStatus(
    @Param('id') id: string,
    @Body('status') status: CorridorStatus,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorStatus(id, status, user);
  }

  @Roles(UserRole.OWNER)
  @Get('limits')
  listLimits() {
    return this.service.listLimits();
  }

  @Roles(UserRole.OWNER)
  @Post('limits')
  createLimit(
    @Body()
    body: {
      countryId?: string;
      currencyCode?: string;
      paymentMethodId?: string;
      agencyId?: string;
      operatorId?: string;
      maxPerLiquidityTransferMinor?: string;
      maxLiquidityTransfersPerDay?: number;
      maxLiquidityBalanceMinor?: string;
      confirmationDelayMinutes?: number;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.upsertLimit(body, user);
  }
}
