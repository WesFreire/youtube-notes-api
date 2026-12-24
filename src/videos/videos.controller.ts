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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user';
import { JwtAuthGuard } from '../auth/jwt.auth.guard';
import type { PublicUser } from '../auth/auth.types';
import { JobsService } from '../jobs/jobs.service';

@Controller('v1')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
export class VideosController {
  constructor(private readonly jobs: JobsService) {}

  @Post('videos')
  submit(
    @CurrentUser() user: PublicUser,
    @Body()
    body: {
      url?: unknown;
      language?: unknown;
      refresh?: unknown;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = this.jobs.submit(user.id, {
      url: body.url ?? '',
      language: body.language,
      refresh: body.refresh,
    });
    res.status(result.status);
    return result.body;
  }

  @Get('videos')
  list(
    @CurrentUser() user: PublicUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.jobs.listVideos(user.id, limit, offset);
  }

  @Get('jobs/:id')
  job(@CurrentUser() user: PublicUser, @Param('id') id: string) {
    const job = this.jobs.getJob(user.id, id);
    if (job === null) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Job not found', details: {} },
      });
    }
    return { job };
  }

  @Get('videos/:videoId')
  video(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getVideo(user.id, videoId);
  }

  @Post('videos/:videoId/refresh')
  refresh(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
    @Body() body: { stage?: string; language?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = this.jobs.refresh(user.id, {
      videoId,
      stage: body.stage,
      language: body.language,
    });
    res.status(result.status);
    return result.body;
  }

  @Get('videos/:videoId/transcript')
  transcript(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getTranscript(user.id, videoId);
  }

  @Get('videos/:videoId/notes')
  notes(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getNotes(user.id, videoId);
  }

  @Get('videos/:videoId/notes.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  notesMarkdown(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getNotesMarkdown(user.id, videoId);
  }

  @Get('videos/:videoId/recall')
  recall(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getRecall(user.id, videoId);
  }

  @Get('videos/:videoId/recall.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  recallMarkdown(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    return this.jobs.getRecallMarkdown(user.id, videoId);
  }

  @Get('videos/:videoId/pdf')
  pdf(
    @CurrentUser() user: PublicUser,
    @Param('videoId') videoId: string,
  ) {
    const bytes = this.jobs.getPdf(user.id, videoId);
    return new StreamableFile(bytes, {
      type: 'application/pdf',
      disposition: 'attachment; filename="study.pdf"',
    });
  }
}
