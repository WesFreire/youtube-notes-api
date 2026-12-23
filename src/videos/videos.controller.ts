import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { JobsService } from '../jobs/jobs.service';

@Controller('v1')
export class VideosController {
  constructor(private readonly jobs: JobsService) {}

  @Post('videos')
  @HttpCode(202)
  submit(
    @Body()
    body: {
      url?: string;
      language?: string;
      refresh?: boolean;
    },
  ) {
    return this.jobs.submit({
      url: body.url ?? '',
      language: body.language,
      refresh: body.refresh,
    }).body;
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
    const found = this.jobs.getVideo(videoId);
    if (found === null) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Video not found', details: {} },
      });
    }
    return found;
  }
}
