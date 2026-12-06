import React, { useState } from 'react';
import { ExternalLink, MessageSquare, Trash2, X } from 'lucide-react';
import type { JiraIssue, JiraMode } from '../../shared/types.ts';

interface JiraBoardProps {
  issues: JiraIssue[];
  jiraMode: JiraMode;
  onRefresh: () => void;
  onClearLocal: () => void;
}

function classifyColumn(status: string): 'todo' | 'progress' | 'review' | 'done' {
  const s = status.toLowerCase();
  if (s.includes('done') || s.includes('complete') || s.includes('closed')) return 'done';
  if (s.includes('review') || s.includes('test') || s.includes('qa')) return 'review';
  if (s.includes('progress')) return 'progress';
  return 'todo';
}

export const JiraBoard: React.FC<JiraBoardProps> = ({
  issues,
  jiraMode,
  onRefresh,
  onClearLocal,
}) => {
  const [selected, setSelected] = useState<JiraIssue | null>(null);

  const columns = [
    { id: 'todo', title: 'To Do', items: issues.filter((i) => classifyColumn(i.status) === 'todo') },
    {
      id: 'progress',
      title: 'In Progress',
      items: issues.filter((i) => classifyColumn(i.status) === 'progress'),
    },
    {
      id: 'review',
      title: 'In Review / QA',
      items: issues.filter((i) => classifyColumn(i.status) === 'review'),
    },
    { id: 'done', title: 'Done', items: issues.filter((i) => classifyColumn(i.status) === 'done') },
  ];

  return (
    <div className="card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>Jira Board</span>
          <span
            className="badge"
            style={{
              background: jiraMode === 'cloud' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(99, 102, 241, 0.15)',
              color: jiraMode === 'cloud' ? '#38bdf8' : '#a5b4fc',
            }}
          >
            {jiraMode === 'cloud' ? 'Jira Cloud' : 'Local Simulator'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {jiraMode === 'local' && issues.length > 0 && (
            <button className="btn btn-danger" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onClearLocal}>
              <Trash2 size={13} /> Hapus Local
            </button>
          )}
          <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onRefresh}>
            Refresh
          </button>
        </div>
      </div>

      <div className="jira-columns">
        {columns.map((col) => (
          <div key={col.id} className="jira-col">
            <div className="jira-col-title">
              <span>{col.title}</span>
              <span>{col.items.length}</span>
            </div>
            {col.items.length === 0 ? (
              <div style={{ fontSize: 12, color: '#526288', paddingTop: 6 }}>Kosong</div>
            ) : (
              col.items.map((issue) => (
                <div
                  key={issue.key}
                  className="jira-ticket"
                  onClick={() => setSelected(issue)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="mono" style={{ fontSize: 11, color: '#60a5fa', fontWeight: 600 }}>
                      {issue.key}
                    </span>
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>{issue.priority}</span>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.35, marginBottom: 6 }}>
                    {issue.summary}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                      color: '#8ea0c6',
                    }}
                  >
                    <span>{issue.assignee}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <MessageSquare size={11} /> {issue.comments.length}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        ))}
      </div>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="mono" style={{ color: '#60a5fa' }}>
                  {selected.key}
                </span>
                <span>{selected.summary}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {selected.url && (
                  <a
                    href={selected.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                    style={{ padding: '4px 10px', fontSize: 12, textDecoration: 'none' }}
                  >
                    Buka di Jira <ExternalLink size={12} />
                  </a>
                )}
                <button className="btn" style={{ padding: 6 }} onClick={() => setSelected(null)}>
                  <X size={15} />
                </button>
              </div>
            </div>

            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span className="pill">Status: {selected.status}</span>
                <span className="pill">Priority: {selected.priority}</span>
                <span className="pill">Assignee: {selected.assignee}</span>
              </div>

              <div>
                <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 4 }}>
                  Deskripsi
                </div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{selected.description || '-'}</div>
              </div>

              {selected.acceptanceCriteria.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 4 }}>
                    Acceptance Criteria
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                    {selected.acceptanceCriteria.map((ac, i) => (
                      <li key={i}>{ac}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 8 }}>
                  Komentar & Laporan Agent ({selected.comments.length})
                </div>
                {selected.comments.length === 0 ? (
                  <div style={{ color: 'var(--muted)' }}>Belum ada komentar.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {selected.comments.map((c) => (
                      <div
                        key={c.id}
                        style={{
                          background: '#0b1020',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          padding: 10,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 11,
                            color: 'var(--muted)',
                            marginBottom: 4,
                          }}
                        >
                          <strong style={{ color: '#e2e8f0' }}>{c.author}</strong>
                          <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.5 }}>{c.body}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
