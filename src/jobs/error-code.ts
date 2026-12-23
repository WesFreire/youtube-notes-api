export function errorCodeForMessage(
  message: string,
  stage: string | null = null,
): string {
  if (message === 'Invalid YouTube video URL') {
    return 'invalid_url';
  }
  if (message.startsWith('No transcript available for language ')) {
    return 'language_not_found';
  }
  if (message.startsWith('No transcript available for video ')) {
    return 'no_transcript';
  }
  if (message === 'YouTube blocked the transcript request from this network') {
    return 'blocked';
  }
  if (message.endsWith(' is unavailable')) {
    return 'unavailable';
  }
  if (message.startsWith('Transcripts are disabled for video ')) {
    return 'transcripts_disabled';
  }
  if (message.includes('age-restricted')) {
    return 'age_restricted';
  }
  if (message === 'Ingest failed') {
    return 'ingest_failed';
  }
  if (message.startsWith('No transcript found for video ')) {
    return 'missing_transcript';
  }
  if (message === 'Set YOUTUBE_NOTES_MODEL to the model name') {
    return 'model_unset';
  }
  if (message.startsWith('Set OPENAI_API_KEY')) {
    return 'api_key_unset';
  }
  if (message.startsWith('The model returned invalid study notes')) {
    return 'invalid_notes';
  }
  if (message === 'Note generation failed') {
    return 'notes_failed';
  }
  if (message.startsWith('No study notes found for video ')) {
    return 'missing_pack';
  }
  if (message.startsWith('The model returned invalid recall items')) {
    return 'invalid_recall';
  }
  if (message === 'Recall generation failed') {
    return 'recall_failed';
  }
  if (message.startsWith('No recall items found for video ')) {
    return 'missing_recall';
  }
  if (message === 'PDF export failed') {
    return 'export_failed';
  }
  if (message.startsWith('Stored files for video ') || message.startsWith('Study notes for video ')) {
    return 'invalid_artifact';
  }
  if (
    message.startsWith('The model provider ') ||
    message === 'Could not reach the model provider' ||
    message === 'The model provider rejected the API key' ||
    message === 'The model provider timed out' ||
    message === 'The model provider rate-limited the request'
  ) {
    return stage === 'recall' ? 'recall_failed' : 'notes_failed';
  }
  return 'internal_error';
}
