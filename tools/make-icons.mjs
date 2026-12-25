import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const icons = fileURLToPath(new URL('../icons/', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'bus-sort-icons-'));
const page = join(work, 'icon.html');
const largest = join(icons, 'icon-512.png');
writeFileSync(page, `<style>body{margin:0}svg{display:block;width:512px;height:512px}</style>${readFileSync(join(icons, 'icon.svg'), 'utf8')}`);
execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--user-data-dir=${join(work, 'profile')}`, '--hide-scrollbars', '--window-size=512,512',
  '--force-device-scale-factor=1', `--screenshot=${largest}`, `file://${page}`,
], { stdio: 'ignore', timeout: 30000 });
for (const size of [180, 192]) {
  execFileSync('sips', ['-z', size, size, largest, '--out', join(icons, `icon-${size}.png`)].map(String), { stdio: 'ignore' });
}
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
