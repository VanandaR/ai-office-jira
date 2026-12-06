import React, { useEffect, useState } from 'react';
import { Building2, Play, RotateCcw, Settings } from 'lucide-react';
import type {
  AgentRole,
  AgentStatus,
  JiraIssue,
  LogEntry,
  OfficeSnapshot,
  PublicAppConfig,
  WorkflowRunState,
} from '../shared/types.ts';
import { OfficeCanvas } from './components/OfficeCanvas.tsx';
import { JiraBoard } from './components/JiraBoard.tsx';
import { AgentLogs } from './components/AgentLogs.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';

const INITIAL_AGENTS: Record<AgentRole, AgentStatus> = {
  pm: {
    id: 'pm',
    name: 'Maya',
    title: 'Product Manager',
    state: 'idle',
    zone: 'pm_desk',
    targetZone: 'pm_desk',
    thought: 'Siap membuat task Jira.',
    color: '#6366f1',
  },
  dev: {
    id: 'dev',
    name: 'Raka',
    title: 'Software Engineer',
    state: 'idle',
    zone: 'dev_desk',
    targetZone: 'dev_desk',
    thought: 'Menunggu task dari Jira.',
    color: '#06b6d4',
  },
  qa: {
    id: 'qa',
    name: 'Sinta',
    title: 'QA Tester',
    state: 'idle',
    zone: 'qa_desk',
    targetZone: 'qa_desk',
    thought: 'Siap menguji kode.',
    color: '#f59e0b',
  },
};

export default function App() {
  const [agents, setAgents] = useState<Record<AgentRole, AgentStatus>>(INITIAL_AGENTS);
  const [workflow, setWorkflow] = useState<WorkflowRunState>({
    running: false,
    runId: null,
    goal: '',
    currentStage: 'idle',
    attempt: 0,
    maxRetries: 2,
    changedFiles: [],
  });
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [config, setConfig] = useState<PublicAppConfig | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentRole | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [goalInput, setGoalInput] = useState(
    'Tambahkan fungsi applyDiscount(amount, discountPercent) dengan validasi input negatif di src/pricing.js beserta unit test-nya'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchConfig = async () => {
    const res = await fetch('/api/config');
    if (res.ok) setConfig(await res.json());
  };

  const refreshIssues = async () => {
    const res = await fetch('/api/jira/issues');
    if (res.ok) {
      const data = await res.json();
      setIssues(data.issues || []);
    }
  };

  useEffect(() => {
    fetchConfig();

    const es = new EventSource('/api/stream');
    es.addEventListener('snapshot', (e) => {
      const snap = JSON.parse((e as MessageEvent).data) as OfficeSnapshot;
      setAgents(snap.agents);
      setWorkflow(snap.workflow);
      setIssues(snap.issues);
      setLogs(snap.logs);
    });
    es.addEventListener('agent', (e) => {
      const ag = JSON.parse((e as MessageEvent).data) as AgentStatus;
      setAgents((prev) => ({ ...prev, [ag.id]: ag }));
    });
    es.addEventListener('workflow', (e) => {
      setWorkflow(JSON.parse((e as MessageEvent).data) as WorkflowRunState);
    });
    es.addEventListener('issues', (e) => {
      setIssues(JSON.parse((e as MessageEvent).data) as JiraIssue[]);
    });
    es.addEventListener('log', (e) => {
      const entry = JSON.parse((e as MessageEvent).data) as LogEntry;
      setLogs((prev) => [...prev.slice(-199), entry]);
    });

    return () => es.close();
  }, []);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!goalInput.trim()) return;

    const res = await fetch('/api/workflow/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: goalInput }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Gagal menjalankan workflow');
    }
  };

  const handleReset = async () => {
    setErrorMsg(null);
    const res = await fetch('/api/office/reset', { method: 'POST' });
    if (!res.ok) {
      const data = await res.json();
      setErrorMsg(data.error || 'Gagal reset');
    }
  };

  const handleClearLocalJira = async () => {
    await fetch('/api/jira/local', { method: 'DELETE' });
    await refreshIssues();
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Building2 size={20} />
          </div>
          <div>
            <h1>AI Office Jira</h1>
            <p>Kantor Virtual Multi-Agent: Maya (PM) → Raka (Dev) → Sinta (QA) → Jira</p>
          </div>
        </div>

        <div className="topbar-actions">
          <span className="pill">
            <span
              className="pill-dot"
              style={{ background: workflow.running ? '#10b981' : '#64748b' }}
            />
            {workflow.running ? `Berjalan (${workflow.currentStage.toUpperCase()})` : 'Siap'}
          </span>

          {config && (
            <>
              <span className="pill">LLM: {config.llmProvider.toUpperCase()}</span>
              <span className="pill">
                Jira: {config.jiraMode === 'cloud' ? `Cloud (${config.jiraProjectKey})` : 'Local Board'}
              </span>
            </>
          )}

          <button className="btn" onClick={() => setShowSettings(true)}>
            <Settings size={15} /> Settings
          </button>
        </div>
      </header>

      <form className="prompt-bar" onSubmit={handleStart}>
        <input
          className="prompt-input"
          value={goalInput}
          onChange={(e) => setGoalInput(e.target.value)}
          placeholder="Ketik instruksi fitur atau bugfix yang ingin dikerjakan tim AI..."
          disabled={workflow.running}
        />
        <button className="btn btn-primary" type="submit" disabled={workflow.running}>
          <Play size={15} /> {workflow.running ? 'Tim Sedang Bekerja...' : 'Jalankan Tim AI'}
        </button>
        <button
          className="btn"
          type="button"
          onClick={handleReset}
          disabled={workflow.running}
          title="Kembalikan posisi agen & bersihkan log"
        >
          <RotateCcw size={15} /> Reset
        </button>
      </form>

      {errorMsg && (
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fca5a5',
            borderRadius: 10,
            padding: '10px 14px',
            fontSize: 13,
          }}
        >
          {errorMsg}
        </div>
      )}

      <div className="main-grid">
        <div className="card">
          <div className="card-header">
            <span>Virtual Office Floor (Klik karakter untuk filter log)</span>
            {workflow.activeTicketKey && (
              <span className="mono" style={{ color: '#60a5fa', fontSize: 12 }}>
                Active Ticket: {workflow.activeTicketKey}
              </span>
            )}
          </div>

          <div className="canvas-wrap">
            <OfficeCanvas
              agents={agents}
              issues={issues}
              selectedAgent={selectedAgent}
              onSelectAgent={(role) =>
                setSelectedAgent((prev) => (prev === role ? null : role))
              }
            />
          </div>

          <div className="agent-strip">
            {(['pm', 'dev', 'qa'] as AgentRole[]).map((role) => {
              const ag = agents[role];
              const isSelected = selectedAgent === role;
              return (
                <div
                  key={role}
                  className={`agent-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => setSelectedAgent((prev) => (prev === role ? null : role))}
                >
                  <div className="agent-card-top">
                    <div className="agent-name">
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: ag.color,
                        }}
                      />
                      <span>{ag.name}</span>
                      <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 11 }}>
                        ({ag.title})
                      </span>
                    </div>
                    <span
                      className="badge"
                      style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}
                    >
                      {ag.state}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.4 }}>
                    {ag.thought}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="right-col">
          <AgentLogs
            logs={logs}
            workflow={workflow}
            selectedAgent={selectedAgent}
            onClearFilter={() => setSelectedAgent(null)}
          />
        </div>
      </div>

      <JiraBoard
        issues={issues}
        jiraMode={config?.jiraMode || 'local'}
        onRefresh={refreshIssues}
        onClearLocal={handleClearLocalJira}
      />

      {showSettings && config && (
        <SettingsModal
          config={config}
          onClose={() => setShowSettings(false)}
          onSaved={(updated) => {
            setConfig(updated);
            refreshIssues();
          }}
        />
      )}
    </div>
  );
}
