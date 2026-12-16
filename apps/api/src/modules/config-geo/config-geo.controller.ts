import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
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
@Roles(UserRole.OWNER, UserRole.OPERATOR)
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
  listCountries(
    @CurrentUser() user: AuthenticatedUser,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.service.listCountries(activeOnly === 'true', user);
  }

  @Roles(UserRole.OWNER)
  @Post('countries')
  createCountry(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createCountry(validateWithZod(createCountrySchema, body), user);
  }

  @Roles(UserRole.OWNER)
  @Patch('countries/:id/status')
  toggleCountry(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.toggleCountry(id, body, user);
  }

  @Get('agencies')
  listAgencies(
    @CurrentUser() user: AuthenticatedUser,
    @Query('countryId') countryId?: string,
  ) {
    return this.service.listAgencies(countryId, user);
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
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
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
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorRate(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Post('corridors/:id/fees')
  updateFees(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorFees(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Patch('corridors/:id/status')
  updateCorridorStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateCorridorStatus(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Get('limits')
  listLimits() {
    return this.service.listLimits();
  }

  @Roles(UserRole.OWNER)
  @Post('limits')
  createLimit(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.upsertLimit(body, user);
  }

  @Roles(UserRole.OWNER)
  @Patch('limits/:id')
  updateLimit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateLimit(id, body, user);
  }
}
