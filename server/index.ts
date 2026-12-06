import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getConfig, loadConfig, toPublicConfig, updateConfig } from './config.js';
import { jiraService } from './jira.js';
import { officeBus } from './office-bus.js';
import { refreshIssues, startOfficeWorkflow } from './orchestrator.js';
import type { AppConfig } from '../shared/types.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// SSE live stream for virtual office & logs
app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  officeBus.addClient(res);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    officeBus.removeClient(res);
  });
});

// Current snapshot
app.get('/api/snapshot', async (_req, res) => {
  await refreshIssues();
  res.json(officeBus.getSnapshot());
});

// Config endpoints
app.get('/api/config', (_req, res) => {
  res.json(toPublicConfig(getConfig()));
});

app.put('/api/config', async (req, res) => {
  try {
    const patch = req.body as Partial<AppConfig>;
    if (patch.targetRepoPath?.trim()) {
      const resolved = path.resolve(patch.targetRepoPath.trim());
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        res.status(400).json({ error: 'Target repo path bukan sebuah direktori.' });
        return;
      }
      patch.targetRepoPath = resolved;
    }
    const updated = await updateConfig(patch);
    await refreshIssues();
    res.json(toPublicConfig(updated));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Jira endpoints
app.post('/api/jira/test', async (_req, res) => {
  try {
    const result = await jiraService.testCloudConnection(getConfig());
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: (err as Error).message });
  }
});

app.get('/api/jira/issues', async (_req, res) => {
  try {
    const result = await jiraService.listIssues(getConfig());
    officeBus.setIssues(result.issues);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.delete('/api/jira/local', async (_req, res) => {
  await jiraService.clearLocalIssues();
  await refreshIssues();
  res.json({ ok: true });
});

// Workflow start & reset
app.post('/api/workflow/start', async (req, res) => {
  try {
    const { goal } = req.body as { goal?: string };
    if (!goal?.trim()) {
      res.status(400).json({ error: 'Masukkan deskripsi task / goal terlebih dahulu.' });
      return;
    }
    const result = await startOfficeWorkflow(goal.trim());
    res.json(result);
  } catch (err) {
    res.status(409).json({ error: (err as Error).message });
  }
});

app.post('/api/office/reset', (_req, res) => {
  if (officeBus.getWorkflow().running) {
    res.status(409).json({ error: 'Tidak bisa reset saat workflow sedang berjalan.' });
    return;
  }
  officeBus.resetAgentsToIdle();
  officeBus.clearLogs();
  officeBus.setWorkflow({
    currentStage: 'idle',
    goal: '',
    activeTicketKey: undefined,
    changedFiles: [],
    lastTestOutput: undefined,
    testPassed: undefined,
  });
  res.json({ ok: true });
});

// Serve built frontend in production if dist exists
const distDir = path.join(process.cwd(), 'dist');
try {
  const st = await fs.stat(distDir);
  if (st.isDirectory()) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }
} catch {
  // dev mode uses Vite dev server
}

async function boot() {
  await loadConfig();
  await refreshIssues();
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => {
    console.log(`[AI Office Jira] API server running at http://localhost:${port}`);
  });
}

boot();
