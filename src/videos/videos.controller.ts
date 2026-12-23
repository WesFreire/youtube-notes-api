import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { JobsService } from '../jobs/jobs.service';

@Controller('v1')
export class VideosController {
  constructor(private readonly jobs: JobsService) {}

  @Post('videos')
  submit(
    @Body()
    body: {
      url?: string;
      language?: string;
      refresh?: boolean;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = this.jobs.submit({
      url: body.url ?? '',
      language: body.language,
      refresh: body.refresh,
    });
    res.status(result.status);
    return result.body;
  }

  @Get('videos')
  list(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.jobs.listVideos(limit, offset);
  }

  @Get('jobs/:id')
  job(@Param('id') id: string) {
    const job = this.jobs.getJob(id);
    if (job === null) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Job not found', details: {} },
      });
    }
    return { job };
  }

  @Get('videos/:videoId')
  video(@Param('videoId') videoId: string) {
    return this.jobs.getVideo(videoId);
  }
}
