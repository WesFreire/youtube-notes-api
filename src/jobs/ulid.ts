const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function createJobId(now = Date.now()): string {
  let time = now;
  let timePart = '';
  for (let i = 0; i < 10; i += 1) {
    timePart = ALPHABET[time % 32] + timePart;
    time = Math.floor(time / 32);
  }
  let randomPart = '';
  for (let i = 0; i < 16; i += 1) {
    randomPart += ALPHABET[Math.floor(Math.random() * 32)];
  }
  return `job_${timePart}${randomPart}`;
}
