import { getConfig } from './config.js';
import { jiraService } from './jira.js';
import { officeBus } from './office-bus.js';
import {
  runDeveloperExecution,
  runPMPlanning,
  runQAInspection,
  type DevResult,
} from './agents.js';

export async function startOfficeWorkflow(goal: string): Promise<{ runId: string }> {
  if (officeBus.getWorkflow().running) {
    throw new Error('Workflow sedang berjalan. Tunggu hingga selesai terlebih dahulu.');
  }

  const config = getConfig();
  const runId = `run-${Date.now()}`;

  officeBus.setWorkflow({
    running: true,
    runId,
    goal,
    currentStage: 'pm',
    activeTicketKey: undefined,
    attempt: 0,
    maxRetries: config.maxRetries,
    changedFiles: [],
    lastTestOutput: undefined,
    testPassed: undefined,
  });

  // Run async in background so HTTP POST returns immediately while SSE streams live progress
  void executePipeline(runId, goal).catch((err) => {
    const msg = (err as Error).message || 'Unknown workflow error';
    officeBus.log('system', 'error', `Workflow gagal: ${msg}`);
    officeBus.setWorkflow({ running: false, currentStage: 'failed' });
  });

  return { runId };
}

async function executePipeline(runId: string, goal: string): Promise<void> {
  const config = getConfig();
  officeBus.log(
    'system',
    'info',
    `Workflow dimulai (${runId}) • Provider: ${config.llmProvider.toUpperCase()} • Jira: ${config.jiraMode.toUpperCase()}`
  );

  try {
    // ========================
    // STAGE 1: PM AGENT (Maya)
    // ========================
    await officeBus.moveAgent('pm', 'pm_desk', 'thinking', 'Menganalisis goal & membuat spesifikasi tiket...');
    const plan = await runPMPlanning(config, goal);
    officeBus.log('pm', 'info', `Maya merancang tiket: "${plan.summary}"`);

    await officeBus.moveAgent('pm', 'jira_board', 'syncing_jira', 'Membuat tiket baru di Jira...');
    const created = await jiraService.createIssue(config, {
      summary: plan.summary,
      description: plan.description,
      acceptanceCriteria: plan.acceptanceCriteria,
      priority: plan.priority,
      assignee: 'Raka (AI Dev)',
    });

    if (created.warning) {
      officeBus.log('pm', 'error', created.warning);
    }

    const issue = created.issue;
    const activeJiraMode = created.modeUsed;
    officeBus.setWorkflow({ activeTicketKey: issue.key });
    officeBus.log('pm', 'jira', `Tiket ${issue.key} dibuat di Jira (${activeJiraMode})`, issue.summary);
    await refreshIssues();

    await officeBus.moveAgent(
      'pm',
      'meeting_table',
      'discussing',
      `Menyerahkan ${issue.key} ke Raka untuk dikerjakan.`,
      issue.key
    );
    officeBus.log('pm', 'handoff', `Maya → Raka: Tolong kerjakan ${issue.key}`);

    // =========================================
    // STAGE 2 & 3: DEV -> QA LOOP WITH RETRIES
    // =========================================
    let qaFeedback: string | undefined;
    const allChanged = new Set<string>();
    const maxAttempts = 1 + Math.max(0, config.maxRetries);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      officeBus.setWorkflow({ currentStage: 'dev', attempt });

      // Dev picks up Jira ticket
      await officeBus.moveAgent(
        'dev',
        'jira_board',
        'syncing_jira',
        `Mengubah status ${issue.key} ke In Progress...`,
        issue.key
      );
      await jiraService.transitionIssue(config, issue.key, ['In Progress'], activeJiraMode);
      await jiraService.addComment(
        config,
        issue.key,
        'Raka (AI Developer)',
        'dev',
        attempt === 1
          ? 'Mulai mengerjakan task di repository target.'
          : `Memperbaiki temuan QA (percobaan ke-${attempt}).`,
        activeJiraMode
      );
      await refreshIssues();

      // Dev works at desk
      await officeBus.moveAgent(
        'dev',
        'dev_desk',
        'writing_code',
        attempt === 1 ? `Menulis kode untuk ${issue.key}...` : `Memperbaiki kode berdasarkan feedback QA...`,
        issue.key
      );

      let devRes: DevResult;
      try {
        devRes = await runDeveloperExecution(config, issue, qaFeedback);
      } catch (err) {
        officeBus.setAgent('dev', { state: 'error', thought: (err as Error).message });
        throw err;
      }

      for (const f of devRes.changedFiles) allChanged.add(f);
      officeBus.setWorkflow({ changedFiles: Array.from(allChanged) });
      officeBus.log('dev', 'success', `Raka selesai coding (${devRes.changedFiles.length} file diubah)`, devRes.summary);

      // Dev updates Jira -> In Review
      await officeBus.moveAgent(
        'dev',
        'jira_board',
        'syncing_jira',
        `Update Jira ${issue.key} → In Review`,
        issue.key
      );
      await jiraService.transitionIssue(
        config,
        issue.key,
        ['In Review', 'Testing', 'Review', 'In Progress'],
        activeJiraMode
      );
      await jiraService.addComment(
        config,
        issue.key,
        'Raka (AI Developer)',
        'dev',
        [
          `Implementasi selesai (Attempt ${attempt}):`,
          `- Ringkasan: ${devRes.summary}`,
          `- File diubah: ${devRes.changedFiles.join(', ') || '(tidak ada)'}`,
          devRes.notes ? `- Catatan: ${devRes.notes}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        activeJiraMode
      );
      await refreshIssues();

      await officeBus.moveAgent(
        'dev',
        'meeting_table',
        'discussing',
        `Handoff ${issue.key} ke Sinta (QA)`,
        issue.key
      );
      officeBus.log('dev', 'handoff', `Raka → Sinta: ${issue.key} siap diuji QA`);

      // ========================
      // STAGE 3: QA AGENT (Sinta)
      // ========================
      officeBus.setWorkflow({ currentStage: 'qa' });
      await officeBus.moveAgent(
        'qa',
        'qa_desk',
        'running_tests',
        `Menguji ${issue.key} & menjalankan ${config.testCommand || 'npm test'}...`,
        issue.key
      );

      const qaRes = await runQAInspection(config, issue, devRes);
      officeBus.setWorkflow({
        lastTestOutput: qaRes.testOutput,
        testPassed: qaRes.passed,
      });

      const checklistText = qaRes.checklist
        .map((c) => `${c.passed ? '[PASS]' : '[FAIL]'} ${c.item} — ${c.note}`)
        .join('\n');

      const qaReport = [
        `Status QA: ${qaRes.passed ? 'PASSED' : 'FAILED'} (Attempt ${attempt})`,
        `Ringkasan: ${qaRes.summary}`,
        `Command: ${qaRes.testCommand}`,
        '',
        'Acceptance Criteria Checklist:',
        checklistText,
        '',
        'Test Output:',
        qaRes.testOutput.slice(0, 1200) || '(no output)',
      ].join('\n');

      await officeBus.moveAgent(
        'qa',
        'jira_board',
        'syncing_jira',
        `Mengirim laporan QA ke Jira ${issue.key}...`,
        issue.key
      );
      await jiraService.addComment(config, issue.key, 'Sinta (AI QA Tester)', 'qa', qaReport, activeJiraMode);

      if (qaRes.passed) {
        await jiraService.transitionIssue(config, issue.key, ['Done', 'Completed', 'Closed'], activeJiraMode);
        await refreshIssues();
        officeBus.log('qa', 'success', `Sinta: ${issue.key} LULUS QA → Jira status Done!`, qaRes.summary);

        await Promise.all([
          officeBus.moveAgent('pm', 'coffee_corner', 'done', `${issue.key} selesai!`, issue.key, 400),
          officeBus.moveAgent('dev', 'coffee_corner', 'done', `Mantap, ${issue.key} lulus QA!`, issue.key, 500),
          officeBus.moveAgent('qa', 'coffee_corner', 'done', `Report ${issue.key} sudah di Jira.`, issue.key, 600),
        ]);

        officeBus.setWorkflow({ running: false, currentStage: 'completed' });
        return;
      }

      // QA failed
      await jiraService.transitionIssue(config, issue.key, ['To Do', 'In Progress'], activeJiraMode);
      await refreshIssues();
      officeBus.log('qa', 'error', `Sinta: ${issue.key} GAGAL QA pada percobaan ${attempt}`, qaRes.summary);

      qaFeedback = `${qaRes.summary}\n${checklistText}\nOutput error:\n${qaRes.testOutput.slice(0, 1000)}`;

      if (attempt < maxAttempts) {
        officeBus.log('qa', 'handoff', `Sinta → Raka: Mengembalikan ${issue.key} untuk perbaikan`);
      }
    }

    officeBus.log('system', 'error', `Workflow selesai dengan status gagal setelah ${maxAttempts} percobaan.`);
    officeBus.setWorkflow({ running: false, currentStage: 'failed' });
  } catch (err) {
    const message = (err as Error).message;
    officeBus.log('system', 'error', `Error pipeline: ${message}`);
    officeBus.setWorkflow({ running: false, currentStage: 'failed' });
  }
}

export async function refreshIssues(): Promise<void> {
  const config = getConfig();
  const res = await jiraService.listIssues(config);
  officeBus.setIssues(res.issues);
}
