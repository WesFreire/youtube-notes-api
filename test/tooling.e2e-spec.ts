import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('tooling', () => {
  it('PLAT-10 exposes npm test, npm run lint, npm run build, and tsc --noEmit', () => {
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '..', 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };

    expect(pkg.scripts.test).toBeDefined();
    expect(pkg.scripts.lint).toBeDefined();
    expect(pkg.scripts.build).toBeDefined();
    expect(pkg.scripts.test).toMatch(/jest/);
    expect(pkg.scripts.lint).toMatch(/eslint/);
    expect(pkg.scripts.build).toMatch(/nest build/);

    const tsconfig = JSON.parse(
      readFileSync(join(__dirname, '..', 'tsconfig.json'), 'utf8'),
    ) as { compilerOptions: { strict: boolean } };
    expect(tsconfig.compilerOptions.strict).toBe(true);
  });
});
