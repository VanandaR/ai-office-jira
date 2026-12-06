import fs from 'node:fs/promises';
import path from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'coverage',
  '.venv',
  '__pycache__',
]);

/**
 * Resolves a relative path safely inside targetRepoPath to prevent path traversal.
 */
export function resolveRepoPath(repoRoot: string, relativePath: string): string {
  const root = path.resolve(repoRoot);
  const cleaned = (relativePath || '.').replace(/^[/\\]+/, '');
  const resolved = path.resolve(root, cleaned);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Access denied: path "${relativePath}" escapes target repository.`);
  }
  return resolved;
}

export async function listRepoFiles(
  repoRoot: string,
  subDir = '.',
  maxFiles = 80
): Promise<string[]> {
  const root = path.resolve(repoRoot);
  const start = resolveRepoPath(root, subDir);
  const results: string[] = [];

  async function walk(dir: string): Promise<void> {
    if (results.length >= maxFiles) return;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        results.push(rel);
      }
    }
  }

  await walk(start);
  return results;
}

export async function readRepoFile(repoRoot: string, relativePath: string): Promise<string> {
  const target = resolveRepoPath(repoRoot, relativePath);
  const content = await fs.readFile(target, 'utf8');
  if (content.length > 24000) {
    return `${content.slice(0, 24000)}\n\n... [truncated, total ${content.length} chars]`;
  }
  return content;
}

export async function writeRepoFile(
  repoRoot: string,
  relativePath: string,
  content: string
): Promise<string> {
  const target = resolveRepoPath(repoRoot, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
  return path.relative(path.resolve(repoRoot), target).replace(/\\/g, '/');
}

export async function searchRepoText(
  repoRoot: string,
  query: string,
  maxMatches = 25
): Promise<Array<{ file: string; line: number; text: string }>> {
  const files = await listRepoFiles(repoRoot, '.', 100);
  const needle = query.toLowerCase();
  const matches: Array<{ file: string; line: number; text: string }> = [];

  for (const rel of files) {
    if (matches.length >= maxMatches) break;
    try {
      const content = await readRepoFile(repoRoot, rel);
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          matches.push({ file: rel, line: i + 1, text: lines[i].trim().slice(0, 180) });
          if (matches.length >= maxMatches) break;
        }
      }
    } catch {
      // Skip binary or unreadable files
    }
  }
  return matches;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  combined: string;
  passed: boolean;
}

export async function runRepoCommand(
  repoRoot: string,
  command: string,
  timeoutMs = 30000
): Promise<CommandResult> {
  const cwd = path.resolve(repoRoot);
  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
    });
    const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
    return { exitCode: 0, stdout, stderr, combined, passed: true };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    const stdout = e.stdout || '';
    const stderr = e.stderr || e.message || 'Command failed';
    const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout,
      stderr,
      combined,
      passed: false,
    };
  }
}
