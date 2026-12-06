import path from 'node:path';
import type { AppConfig, JiraIssue } from '../shared/types.js';
import { callLLM, parseJsonResponse, type ChatMessage } from './llm.js';
import { officeBus } from './office-bus.js';
import {
  listRepoFiles,
  readRepoFile,
  runRepoCommand,
  searchRepoText,
  writeRepoFile,
} from './workspace-tools.js';

export interface PMResult {
  summary: string;
  description: string;
  acceptanceCriteria: string[];
  priority: 'Low' | 'Medium' | 'High';
}

export interface DevResult {
  summary: string;
  changedFiles: string[];
  notes: string;
}

export interface QAResult {
  passed: boolean;
  summary: string;
  checklist: Array<{ item: string; passed: boolean; note: string }>;
  testCommand: string;
  testOutput: string;
}

export async function runPMPlanning(config: AppConfig, goal: string): Promise<PMResult> {
  const files = await listRepoFiles(config.targetRepoPath, '.', 40);

  if (config.llmProvider === 'demo') {
    officeBus.log('pm', 'info', '[DEMO MODE] Maya menganalisis struktur repo & menyusun task Jira...');
    await sleep(700);
    const hasPricing = files.some((f) => f.includes('pricing.js'));
    if (hasPricing) {
      return {
        summary: `[Feature] ${goal.slice(0, 72)}`,
        description:
          `User meminta implementasi pada module pricing: "${goal}".\n` +
          `File relevan ditemukan di repo: ${files.join(', ')}.`,
        acceptanceCriteria: [
          'Tambahkan fungsi/validasi sesuai requirement pada src/pricing.js tanpa merusak fungsi yang sudah ada.',
          'Tambahkan unit test di tests/pricing.test.js yang menguji skenario normal dan edge case.',
          'Seluruh test suite (npm test) lulus dengan exit code 0.',
        ],
        priority: 'High',
      };
    }

    return {
      summary: `[Task] ${goal.slice(0, 72)}`,
      description: `Permintaan dari user: "${goal}". Repo target memiliki ${files.length} file.`,
      acceptanceCriteria: [
        'Implementasi perubahan sesuai spesifikasi task pada repository target.',
        'Pastikan command test lulus tanpa error.',
      ],
      priority: 'Medium',
    };
  }

  const prompt = [
    'Kamu adalah Maya, Product Manager teknis di kantor AI.',
    'Tugasmu: ubah permintaan user menjadi satu tiket Jira yang jelas, terstruktur, dan actionable untuk Developer & QA.',
    `Daftar file di repo target (${path.basename(config.targetRepoPath)}):`,
    files.join('\n') || '(kosong)',
    '',
    'Balas HANYA dalam JSON valid dengan schema:',
    '{',
    '  "summary": "Judul tiket singkat & jelas (maks 80 karakter)",',
    '  "description": "Penjelasan teknis latar belakang & ruang lingkup perubahan",',
    '  "acceptanceCriteria": ["Kriteria 1", "Kriteria 2", "Kriteria 3"],',
    '  "priority": "Low" | "Medium" | "High"',
    '}',
  ].join('\n');

  const raw = await callLLM(
    config,
    [
      { role: 'system', content: prompt },
      { role: 'user', content: `Permintaan user:\n${goal}` },
    ],
    { jsonMode: true, temperature: 0.2 }
  );

  const parsed = parseJsonResponse<Partial<PMResult>>(raw);
  return {
    summary: parsed.summary?.trim() || goal.slice(0, 75),
    description: parsed.description?.trim() || goal,
    acceptanceCriteria:
      Array.isArray(parsed.acceptanceCriteria) && parsed.acceptanceCriteria.length > 0
        ? parsed.acceptanceCriteria.map(String)
        : ['Implementasikan fitur sesuai deskripsi', 'Semua unit test lulus'],
    priority: (['Low', 'Medium', 'High'].includes(parsed.priority || '')
      ? parsed.priority
      : 'Medium') as 'Low' | 'Medium' | 'High',
  };
}

interface DevToolAction {
  thought: string;
  action: 'list_files' | 'read_file' | 'search_files' | 'write_file' | 'run_command' | 'finish';
  path?: string;
  query?: string;
  content?: string;
  command?: string;
  summary?: string;
  notes?: string;
}

export async function runDeveloperExecution(
  config: AppConfig,
  issue: JiraIssue,
  qaFeedback?: string
): Promise<DevResult> {
  if (config.llmProvider === 'demo') {
    return runDemoDeveloper(config, issue, qaFeedback);
  }

  const changedFiles = new Set<string>();
  const repoFiles = await listRepoFiles(config.targetRepoPath, '.', 50);

  const systemPrompt = [
    'Kamu adalah Raka, Senior Software Engineer di kantor AI.',
    'Tugasmu mengerjakan tiket Jira langsung di repository lokal menggunakan tool JSON satu per satu.',
    'Aturan penting:',
    '1. Selalu baca file relevan dulu sebelum mengubahnya.',
    '2. Tulis kode lengkap dan bersih saat memakai write_file (jangan pakai placeholder "...").',
    '3. Setelah edit, jalankan test command untuk memastikan tidak ada syntax error atau test gagal.',
    '4. Jika sudah selesai dan test lulus, panggil action "finish".',
    '',
    'Format output HARUS berupa SATU objek JSON valid:',
    '{',
    '  "thought": "Alasan singkat langkah ini",',
    '  "action": "list_files" | "read_file" | "search_files" | "write_file" | "run_command" | "finish",',
    '  "path": "relative/path (untuk list_files, read_file, write_file)",',
    '  "query": "kata kunci (untuk search_files)",',
    '  "content": "isi file lengkap (untuk write_file)",',
    '  "command": "perintah shell (untuk run_command)",',
    '  "summary": "ringkasan perubahan (untuk finish)",',
    '  "notes": "catatan teknis untuk QA (untuk finish)"',
    '}',
  ].join('\n');

  const initialUser = [
    `Tiket Jira: ${issue.key} — ${issue.summary}`,
    `Deskripsi:\n${issue.description}`,
    `Acceptance Criteria:\n${issue.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
    `Test Command: ${config.testCommand || 'npm test'}`,
    qaFeedback ? `\nFEEDBACK REVISI DARI QA:\n${qaFeedback}` : '',
    `\nFile awal di repo:\n${repoFiles.join('\n')}`,
  ].join('\n\n');

  const history: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: initialUser },
  ];

  const maxSteps = 8;
  for (let step = 1; step <= maxSteps; step++) {
    const raw = await callLLM(config, history, { jsonMode: true, temperature: 0.15 });
    const act = parseJsonResponse<DevToolAction>(raw);
    officeBus.setAgent('dev', { thought: act.thought || `Langkah ${step}: ${act.action}` });
    history.push({ role: 'assistant', content: raw });

    if (act.action === 'finish') {
      return {
        summary: act.summary || 'Implementasi selesai',
        changedFiles: Array.from(changedFiles),
        notes: act.notes || '',
      };
    }

    let observation = '';
    try {
      if (act.action === 'list_files') {
        const list = await listRepoFiles(config.targetRepoPath, act.path || '.', 60);
        officeBus.log('dev', 'tool', `list_files("${act.path || '.'}") → ${list.length} file`);
        observation = JSON.stringify(list);
      } else if (act.action === 'read_file' && act.path) {
        const content = await readRepoFile(config.targetRepoPath, act.path);
        officeBus.log('dev', 'tool', `read_file("${act.path}")`);
        observation = content;
      } else if (act.action === 'search_files' && act.query) {
        const matches = await searchRepoText(config.targetRepoPath, act.query);
        officeBus.log('dev', 'tool', `search_files("${act.query}") → ${matches.length} hasil`);
        observation = JSON.stringify(matches);
      } else if (act.action === 'write_file' && act.path && typeof act.content === 'string') {
        const saved = await writeRepoFile(config.targetRepoPath, act.path, act.content);
        changedFiles.add(saved);
        officeBus.log('dev', 'tool', `write_file("${saved}")`);
        observation = `Berhasil menulis file: ${saved}`;
      } else if (act.action === 'run_command' && act.command) {
        officeBus.log('dev', 'tool', `run_command("${act.command}")`);
        const res = await runRepoCommand(config.targetRepoPath, act.command);
        observation = `exitCode=${res.exitCode}\n${res.combined.slice(0, 4000)}`;
      } else {
        observation = 'Action atau parameter tidak valid. Gunakan salah satu action yang tersedia.';
      }
    } catch (err) {
      observation = `Tool error: ${(err as Error).message}`;
    }

    history.push({
      role: 'user',
      content: `OBSERVATION (step ${step}/${maxSteps}):\n${observation}`,
    });
  }

  return {
    summary: 'Developer mencapai batas langkah iterasi.',
    changedFiles: Array.from(changedFiles),
    notes: 'Mohon QA memeriksa perubahan yang sudah tersimpan.',
  };
}

async function runDemoDeveloper(
  config: AppConfig,
  issue: JiraIssue,
  qaFeedback?: string
): Promise<DevResult> {
  officeBus.log('dev', 'info', `[DEMO MODE] Raka membaca repo untuk ${issue.key}...`);
  const files = await listRepoFiles(config.targetRepoPath, '.', 30);
  await sleep(650);

  const changedFiles: string[] = [];
  const hasPricing = files.includes('src/pricing.js');

  if (hasPricing) {
    const current = await readRepoFile(config.targetRepoPath, 'src/pricing.js');
    officeBus.log('dev', 'tool', 'read_file("src/pricing.js")');

    if (!current.includes('applyDiscount')) {
      const updatedPricing = `${current.trimEnd()}

export function applyDiscount(amount, discountPercent) {
  if (typeof amount !== 'number' || Number.isNaN(amount) || amount < 0) {
    throw new RangeError('amount must be a non-negative number');
  }
  if (typeof discountPercent !== 'number' || discountPercent < 0 || discountPercent > 100) {
    throw new RangeError('discountPercent must be between 0 and 100');
  }
  return Math.round(amount * (1 - discountPercent / 100));
}
`;
      await writeRepoFile(config.targetRepoPath, 'src/pricing.js', updatedPricing);
      changedFiles.push('src/pricing.js');
      officeBus.log('dev', 'tool', 'write_file("src/pricing.js") — menambahkan applyDiscount()');
    }

    if (files.includes('tests/pricing.test.js')) {
      const testCurrent = await readRepoFile(config.targetRepoPath, 'tests/pricing.test.js');
      if (!testCurrent.includes('applyDiscount')) {
        const updatedTest = testCurrent
          .replace(
            "import { calculateSubtotal, formatIDR } from '../src/pricing.js';",
            "import { calculateSubtotal, formatIDR, applyDiscount } from '../src/pricing.js';"
          )
          .trimEnd() +
          `\n
test('applyDiscount calculates percentage discount accurately', () => {
  assert.equal(applyDiscount(100000, 15), 85000);
});

test('applyDiscount rejects negative amount or invalid discountPercent', () => {
  assert.throws(() => applyDiscount(-1000, 10), RangeError);
  assert.throws(() => applyDiscount(10000, 150), RangeError);
});
`;
        await writeRepoFile(config.targetRepoPath, 'tests/pricing.test.js', updatedTest);
        changedFiles.push('tests/pricing.test.js');
        officeBus.log('dev', 'tool', 'write_file("tests/pricing.test.js") — menambah unit test diskon');
      }
    }
  } else {
    officeBus.log(
      'dev',
      'info',
      `[DEMO MODE] Repo custom terdeteksi (${files.length} file); melewati edit otomatis agar repo Anda tetap aman.`
    );
  }

  const testCmd = config.testCommand || 'npm test';
  officeBus.log('dev', 'tool', `run_command("${testCmd}")`);
  const cmdRes = await runRepoCommand(config.targetRepoPath, testCmd);

  return {
    summary:
      changedFiles.length > 0
        ? `Implementasi selesai pada ${changedFiles.join(', ')} (Demo Mode).`
        : `Analisis selesai untuk ${issue.key}${qaFeedback ? ' (revisi)' : ''}.`,
    changedFiles,
    notes: `Local test run (${testCmd}) exitCode=${cmdRes.exitCode}.`,
  };
}

interface QAEvalResponse {
  passed: boolean;
  summary: string;
  checklist: Array<{ item: string; passed: boolean; note: string }>;
}

export async function runQAInspection(
  config: AppConfig,
  issue: JiraIssue,
  devResult: DevResult
): Promise<QAResult> {
  const testCommand = config.testCommand || 'npm test';
  officeBus.setAgent('qa', { thought: `Menjalankan "${testCommand}" di repo target...` });
  officeBus.log('qa', 'tool', `run_command("${testCommand}")`);
  const testRes = await runRepoCommand(config.targetRepoPath, testCommand);

  const fileSnippets: string[] = [];
  for (const rel of devResult.changedFiles.slice(0, 5)) {
    try {
      const content = await readRepoFile(config.targetRepoPath, rel);
      fileSnippets.push(`--- ${rel} ---\n${content.slice(0, 4000)}`);
    } catch {
      // ignore missing file
    }
  }

  if (config.llmProvider === 'demo') {
    await sleep(600);
    const passed = testRes.passed;
    return {
      passed,
      summary: passed
        ? `Semua test lulus (${testCommand}, exit code 0). Implementasi memenuhi Acceptance Criteria.`
        : `Test gagal (${testCommand}, exit code ${testRes.exitCode}). Perlu perbaikan Developer.`,
      checklist: issue.acceptanceCriteria.map((ac) => ({
        item: ac,
        passed,
        note: passed ? 'Terverifikasi oleh test runner.' : 'Gagal saat eksekusi test command.',
      })),
      testCommand,
      testOutput: testRes.combined.slice(0, 3000),
    };
  }

  const qaPrompt = [
    'Kamu adalah Sinta, QA Engineer di kantor AI.',
    'Evaluasi apakah perubahan Developer memenuhi Acceptance Criteria tiket Jira berdasarkan hasil test nyata dan isi file.',
    'ATURAN KETAT: Jika test command memiliki exitCode != 0, maka "passed" WAJIB false.',
    '',
    'Balas HANYA JSON valid:',
    '{',
    '  "passed": true | false,',
    '  "summary": "Ringkasan hasil QA untuk dilaporkan ke Jira",',
    '  "checklist": [ { "item": "AC", "passed": true | false, "note": "alasan singkat" } ]',
    '}',
  ].join('\n');

  const userContext = [
    `Tiket: ${issue.key} — ${issue.summary}`,
    `Acceptance Criteria:\n${issue.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
    `Dev Summary: ${devResult.summary}`,
    `Changed Files: ${devResult.changedFiles.join(', ') || '(tidak ada file diubah)'}`,
    `Test Command: ${testCommand}`,
    `Test Exit Code: ${testRes.exitCode} (passed=${testRes.passed})`,
    `Test Output:\n${testRes.combined.slice(0, 3500)}`,
    fileSnippets.length > 0 ? `\nIsi file yang diubah:\n${fileSnippets.join('\n\n')}` : '',
  ].join('\n\n');

  const raw = await callLLM(
    config,
    [
      { role: 'system', content: qaPrompt },
      { role: 'user', content: userContext },
    ],
    { jsonMode: true, temperature: 0.1 }
  );

  const parsed = parseJsonResponse<Partial<QAEvalResponse>>(raw);
  const finalPassed = testRes.passed && Boolean(parsed.passed);

  return {
    passed: finalPassed,
    summary:
      parsed.summary?.trim() ||
      (finalPassed ? 'QA Passed: semua kriteria & test lulus.' : 'QA Failed: ada kendala pada hasil test.'),
    checklist:
      Array.isArray(parsed.checklist) && parsed.checklist.length > 0
        ? parsed.checklist
        : issue.acceptanceCriteria.map((item) => ({
            item,
            passed: finalPassed,
            note: finalPassed ? 'OK' : 'Periksa output test.',
          })),
    testCommand,
    testOutput: testRes.combined.slice(0, 3000),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
