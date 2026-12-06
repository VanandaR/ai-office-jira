import React, { useEffect, useRef, useState } from 'react';
import type { AgentRole, LogEntry, WorkflowRunState } from '../../shared/types.ts';

interface AgentLogsProps {
  logs: LogEntry[];
  workflow: WorkflowRunState;
  selectedAgent: AgentRole | null;
  onClearFilter: () => void;
}

const AGENT_COLORS: Record<string, string> = {
  pm: '#818cf8',
  dev: '#22d3ee',
  qa: '#fbbf24',
  system: '#94a3b8',
};

export const AgentLogs: React.FC<AgentLogsProps> = ({
  logs,
  workflow,
  selectedAgent,
  onClearFilter,
}) => {
  const [tab, setTab] = useState<'logs' | 'files'>('logs');
  const endRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs = selectedAgent
    ? logs.filter((l) => l.agent === selectedAgent || l.agent === 'system')
    : logs;

  useEffect(() => {
    if (tab === 'logs') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [visibleLogs.length, tab]);

  return (
    <div className="card">
      <div className="card-header">
        <div className="tabs">
          <button
            className={`tab-btn ${tab === 'logs' ? 'active' : ''}`}
            onClick={() => setTab('logs')}
          >
            Aktivitas Agen ({visibleLogs.length})
          </button>
          <button
            className={`tab-btn ${tab === 'files' ? 'active' : ''}`}
            onClick={() => setTab('files')}
          >
            File & Test Output
          </button>
        </div>
        {selectedAgent && (
          <button className="btn" style={{ padding: '4px 9px', fontSize: 11 }} onClick={onClearFilter}>
            Filter: {selectedAgent.toUpperCase()} ×
          </button>
        )}
      </div>

      {tab === 'logs' ? (
        <div className="logs-list">
          {visibleLogs.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: 13, padding: 8 }}>
              Belum ada aktivitas. Masukkan prompt task di atas untuk menggerakkan tim AI di kantor.
            </div>
          ) : (
            visibleLogs.map((item) => (
              <div key={item.id} className="log-item">
                <div className="log-meta">
                  <span style={{ color: AGENT_COLORS[item.agent] || '#cbd5e1', fontWeight: 700 }}>
                    {item.agent.toUpperCase()} · {item.type.toUpperCase()}
                  </span>
                  <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
                </div>
                <div>{item.message}</div>
                {item.detail && (
                  <div style={{ marginTop: 4, fontSize: 11, color: 'var(--muted)', whiteSpace: 'pre-wrap' }}>
                    {item.detail}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>
      ) : (
        <div className="logs-list">
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6 }}>
              File yang Diubah Raka ({workflow.changedFiles.length})
            </div>
            {workflow.changedFiles.length === 0 ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>Belum ada file yang diubah.</div>
            ) : (
              <ul className="mono" style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#67e8f9' }}>
                {workflow.changedFiles.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6 }}>
              Hasil Test Runner Terakhir (Sinta QA)
            </div>
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 10,
                background: '#090e1c',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 11,
                whiteSpace: 'pre-wrap',
                color: workflow.testPassed === false ? '#fca5a5' : '#a7f3d0',
              }}
            >
              {workflow.lastTestOutput || 'Belum ada eksekusi test.'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
