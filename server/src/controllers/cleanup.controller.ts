import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import {
  CleanupDeckQueryDto,
  CleanupDeckResponseDto,
  CleanupQueueQueryDto,
  CleanupQueueResponseDto,
  CleanupQueueResultsDto,
  CleanupRunDto,
  CleanupScopeResponseDto,
} from 'src/dtos/cleanup.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { CleanupService } from 'src/services/cleanup.service.js';

const history = new HistoryBuilder().added('v4').beta('v4');

@ApiTags(ApiTag.Cleanup)
@Controller('cleanup')
export class CleanupController {
  constructor(private service: CleanupService) {}

  @Get('scopes')
  @Authenticated({ permission: Permission.AssetRead })
  @Endpoint({
    summary: 'Get cleanup scopes',
    description:
      'Return the top cleanup candidate of each scope type: busiest day, oldest month, videos and duplicates.',
    history,
  })
  getCleanupScopes(@Auth() auth: AuthDto): Promise<CleanupScopeResponseDto[]> {
    return this.service.getScopes(auth);
  }

  @Get('deck')
  @Authenticated({ permission: Permission.AssetRead })
  @Endpoint({
    summary: 'Get cleanup deck',
    description: 'Return the next cleanup cards of a scope, highest priority first.',
    history,
  })
  getCleanupDeck(@Auth() auth: AuthDto, @Query() dto: CleanupDeckQueryDto): Promise<CleanupDeckResponseDto> {
    return this.service.getDeck(auth, dto);
  }

  @Put('keep')
  @Authenticated({ permission: Permission.AssetUpdate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Keep assets',
    description: 'Hide assets from cleanup for 90 days and lower their priority afterwards.',
    history,
  })
  keepCleanupAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.keep(auth, dto);
  }

  @Delete('keep')
  @Authenticated({ permission: Permission.AssetUpdate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Undo keep',
    description: 'Undo the last keep of assets.',
    history,
  })
  unkeepCleanupAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.unkeep(auth, dto);
  }

  @Get('queue')
  @Authenticated({ permission: Permission.AssetRead })
  @Endpoint({
    summary: 'Get cleanup queue',
    description: 'Return the assets waiting to be deleted by the next cleanup run.',
    history,
  })
  getCleanupQueue(@Auth() auth: AuthDto, @Query() dto: CleanupQueueQueryDto): Promise<CleanupQueueResponseDto> {
    return this.service.getQueue(auth, dto);
  }

  @Put('queue')
  @Authenticated({ permission: Permission.AssetDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Queue assets for deletion',
    description: 'Add assets to the cleanup queue. They are deleted by the next scheduled run.',
    history,
  })
  enqueueCleanupAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.enqueue(auth, dto);
  }

  @Delete('queue')
  @Authenticated({ permission: Permission.AssetDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Remove assets from the cleanup queue',
    description: 'Cancel the deletion of queued assets.',
    history,
  })
  dequeueCleanupAssets(@Auth() auth: AuthDto, @Body() dto: BulkIdsDto): Promise<void> {
    return this.service.dequeue(auth, dto);
  }

  @Post('queue/results')
  @Authenticated({ permission: Permission.AssetDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Report Google Photos delete results',
    description: 'Report which due assets were deleted in Google Photos. Deleted assets move to the trash.',
    history,
  })
  reportCleanupResults(@Auth() auth: AuthDto, @Body() dto: CleanupQueueResultsDto): Promise<void> {
    return this.service.reportResults(auth, dto);
  }

  @Post('run')
  @Authenticated({ permission: Permission.JobCreate, admin: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Run the cleanup queue now',
    description:
      'Queue a cleanup run immediately instead of waiting for the schedule. Pass ids to run only those queued assets.',
    history,
  })
  runCleanup(@Auth() auth: AuthDto, @Body() dto: CleanupRunDto): Promise<void> {
    return this.service.runNow(auth, dto);
  }
}
