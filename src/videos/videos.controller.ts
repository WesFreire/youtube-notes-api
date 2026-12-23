import {
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  StreamableFile,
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
      url?: unknown;
      language?: unknown;
      refresh?: unknown;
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

  @Post('videos/:videoId/refresh')
  refresh(
    @Param('videoId') videoId: string,
    @Body() body: { stage?: string; language?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = this.jobs.refresh({
      videoId,
      stage: body.stage,
      language: body.language,
    });
    res.status(result.status);
    return result.body;
  }

  @Get('videos/:videoId/transcript')
  transcript(@Param('videoId') videoId: string) {
    return this.jobs.getTranscript(videoId);
  }

  @Get('videos/:videoId/notes')
  notes(@Param('videoId') videoId: string) {
    return this.jobs.getNotes(videoId);
  }

  @Get('videos/:videoId/notes.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  notesMarkdown(@Param('videoId') videoId: string) {
    return this.jobs.getNotesMarkdown(videoId);
  }

  @Get('videos/:videoId/recall')
  recall(@Param('videoId') videoId: string) {
    return this.jobs.getRecall(videoId);
  }

  @Get('videos/:videoId/recall.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  recallMarkdown(@Param('videoId') videoId: string) {
    return this.jobs.getRecallMarkdown(videoId);
  }

  @Get('videos/:videoId/pdf')
  pdf(@Param('videoId') videoId: string) {
    const bytes = this.jobs.getPdf(videoId);
    return new StreamableFile(bytes, {
      type: 'application/pdf',
      disposition: 'attachment; filename="study.pdf"',
    });
  }
}
