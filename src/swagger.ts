import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function setupSwagger(app: INestApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('YouTube Notes API')
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('ytn_refresh')
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
}
