import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveRepoPath } from '../workspace-tools.js';
import { parseJsonResponse } from '../llm.js';

test('resolveRepoPath prevents path traversal outside repoRoot', () => {
  const root = path.resolve(process.cwd(), 'sample-workspace');
  const inside = resolveRepoPath(root, 'src/pricing.js');
  assert.ok(inside.startsWith(root));

  assert.throws(() => resolveRepoPath(root, '../../etc/passwd'), /Access denied/);
});

test('parseJsonResponse handles fenced markdown JSON and plain JSON', () => {
  const fenced = 'Here is output:\n```json\n{"passed": true, "summary": "OK"}\n```';
  const parsed = parseJsonResponse<{ passed: boolean; summary: string }>(fenced);
  assert.equal(parsed.passed, true);
  assert.equal(parsed.summary, 'OK');
});
