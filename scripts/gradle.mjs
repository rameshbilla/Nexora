// Runs the Android Gradle wrapper from the android/ folder on Windows, macOS and Linux.
// Usage: node scripts/gradle.mjs assembleSmsEnabledDebug
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const androidDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'android');
const win = process.platform === 'win32';
// Relative to cwd, so spaces in the project path don't break the Windows shell.
const wrapper = win ? '.\\gradlew.bat' : './gradlew';

const r = spawnSync(wrapper, process.argv.slice(2), { cwd: androidDir, stdio: 'inherit', shell: win });
process.exit(r.status ?? 1);
