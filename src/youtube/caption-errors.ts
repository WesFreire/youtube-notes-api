export class CaptionError extends Error {
  constructor(message = 'CaptionError') {
    super(message);
    this.name = new.target.name;
  }
}

export class NoTranscript extends CaptionError {}
export class VideoUnavailable extends CaptionError {}
export class RequestBlocked extends CaptionError {}
export class TranscriptsDisabled extends CaptionError {}
export class AgeRestricted extends CaptionError {}
export class IngestFailed extends CaptionError {}
export class CaptionTimeout extends CaptionError {}
export class CaptionConnection extends CaptionError {}
