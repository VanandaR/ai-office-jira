import React, { useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import type { JiraAuthType, JiraMode, LLMProvider, PublicAppConfig } from '../../shared/types.ts';

interface SettingsModalProps {
  config: PublicAppConfig;
  onClose: () => void;
  onSaved: (updated: PublicAppConfig) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ config, onClose, onSaved }) => {
  const [targetRepoPath, setTargetRepoPath] = useState(config.targetRepoPath);
  const [testCommand, setTestCommand] = useState(config.testCommand);
  const [maxRetries, setMaxRetries] = useState(config.maxRetries);

  const [llmProvider, setLlmProvider] = useState<LLMProvider>(config.llmProvider);
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState(config.geminiModel);

  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(config.openaiBaseUrl);
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [openaiModel, setOpenaiModel] = useState(config.openaiModel);

  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(config.ollamaBaseUrl);
  const [ollamaModel, setOllamaModel] = useState(config.ollamaModel);

  const [jiraMode, setJiraMode] = useState<JiraMode>(config.jiraMode);
  const [jiraAuthType, setJiraAuthType] = useState<JiraAuthType>(config.jiraAuthType || 'cloud_basic');
  const [jiraBaseUrl, setJiraBaseUrl] = useState(config.jiraBaseUrl);
  const [jiraEmail, setJiraEmail] = useState(config.jiraEmail);
  const [jiraApiToken, setJiraApiToken] = useState('');
  const [jiraProjectKey, setJiraProjectKey] = useState(config.jiraProjectKey);
  const [jiraIssueType, setJiraIssueType] = useState(config.jiraIssueType);

  const [saving, setSaving] = useState(false);
  const [testingJira, setTestingJira] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const saveSettings = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload: Record<string, unknown> = {
        targetRepoPath,
        testCommand,
        maxRetries,
        llmProvider,
        geminiModel,
        openaiBaseUrl,
        openaiModel,
        ollamaBaseUrl,
        ollamaModel,
        jiraMode,
        jiraAuthType,
        jiraBaseUrl,
        jiraEmail,
        jiraProjectKey,
        jiraIssueType,
      };
      if (geminiApiKey.trim()) payload.geminiApiKey = geminiApiKey.trim();
      if (openaiApiKey.trim()) payload.openaiApiKey = openaiApiKey.trim();
      if (jiraApiToken.trim()) payload.jiraApiToken = jiraApiToken.trim();

      const res = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi');
      onSaved(data);
      setStatusMsg({ ok: true, text: 'Konfigurasi tersimpan!' });
      setTimeout(onClose, 500);
    } catch (err) {
      setStatusMsg({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const testJiraConnection = async () => {
    setTestingJira(true);
    setStatusMsg(null);
    try {
      // Save current Jira settings first
      const payload: Record<string, unknown> = {
        jiraMode,
        jiraAuthType,
        jiraBaseUrl,
        jiraEmail,
        jiraProjectKey,
        jiraIssueType,
      };
      if (jiraApiToken.trim()) payload.jiraApiToken = jiraApiToken.trim();
      await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const res = await fetch('/api/jira/test', { method: 'POST' });
      const data = (await res.json()) as { ok: boolean; message: string };
      setStatusMsg({ ok: data.ok, text: data.message });
    } catch (err) {
      setStatusMsg({ ok: false, text: (err as Error).message });
    } finally {
      setTestingJira(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <span>Pengaturan Repo, AI Provider & Jira</span>
          <button className="btn" style={{ padding: 6 }} onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-grid">
            <div className="field full">
              <label>Target Repository Path (Folder kode yang dikerjakan Raka & diuji Sinta)</label>
              <input value={targetRepoPath} onChange={(e) => setTargetRepoPath(e.target.value)} />
            </div>
            <div className="field">
              <label>Test Command (Dijalankan QA Tester)</label>
              <input value={testCommand} onChange={(e) => setTestCommand(e.target.value)} />
            </div>
            <div className="field">
              <label>Max QA → Dev Retry</label>
              <input
                type="number"
                min={0}
                max={5}
                value={maxRetries}
                onChange={(e) => setMaxRetries(Number(e.target.value))}
              />
            </div>
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%', margin: 0 }} />

          <div className="form-grid">
            <div className="field full">
              <label>LLM Provider untuk Agen (Maya, Raka, Sinta)</label>
              <select
                value={llmProvider}
                onChange={(e) => setLlmProvider(e.target.value as LLMProvider)}
              >
                <option value="demo">Demo Mode (Tanpa API Key — aman untuk test alur)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI-Compatible (OpenAI / OpenRouter / Groq / DeepSeek)</option>
                <option value="ollama">Ollama (LLM Lokal)</option>
              </select>
            </div>

            {llmProvider === 'gemini' && (
              <>
                <div className="field">
                  <label>
                    Gemini API Key {config.hasGeminiApiKey ? '(Sudah tersimpan)' : ''}
                  </label>
                  <input
                    type="password"
                    placeholder={config.hasGeminiApiKey ? '•••••••• (kosongkan jika tidak ganti)' : 'AIza...'}
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Gemini Model</label>
                  <input value={geminiModel} onChange={(e) => setGeminiModel(e.target.value)} />
                </div>
              </>
            )}

            {llmProvider === 'openai' && (
              <>
                <div className="field full">
                  <label>Base URL</label>
                  <input value={openaiBaseUrl} onChange={(e) => setOpenaiBaseUrl(e.target.value)} />
                </div>
                <div className="field">
                  <label>API Key {config.hasOpenaiApiKey ? '(Sudah tersimpan)' : ''}</label>
                  <input
                    type="password"
                    placeholder={config.hasOpenaiApiKey ? '••••••••' : 'sk-...'}
                    value={openaiApiKey}
                    onChange={(e) => setOpenaiApiKey(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Model</label>
                  <input value={openaiModel} onChange={(e) => setOpenaiModel(e.target.value)} />
                </div>
              </>
            )}

            {llmProvider === 'ollama' && (
              <>
                <div className="field">
                  <label>Ollama URL</label>
                  <input value={ollamaBaseUrl} onChange={(e) => setOllamaBaseUrl(e.target.value)} />
                </div>
                <div className="field">
                  <label>Ollama Model</label>
                  <input value={ollamaModel} onChange={(e) => setOllamaModel(e.target.value)} />
                </div>
              </>
            )}
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%', margin: 0 }} />

          <div className="form-grid">
            <div className="field full">
              <label>Mode Integrasi Jira</label>
              <select value={jiraMode} onChange={(e) => setJiraMode(e.target.value as JiraMode)}>
                <option value="local">Local Jira Simulator (Board lokal siap pakai)</option>
                <option value="cloud">Jira Asli (Jira Cloud / Jira Server & Data Center)</option>
              </select>
            </div>

            {jiraMode === 'cloud' && (
              <>
                <div className="field full">
                  <label>Tipe Autentikasi Jira</label>
                  <select
                    value={jiraAuthType}
                    onChange={(e) => setJiraAuthType(e.target.value as JiraAuthType)}
                  >
                    <option value="pat_bearer">
                      Jira Server / Data Center — PAT (Bearer Token, REST API v2)
                    </option>
                    <option value="cloud_basic">
                      Jira Cloud (*.atlassian.net) — Email + API Token (Basic Auth, REST API v3)
                    </option>
                  </select>
                </div>
                <div className="field full">
                  <label>Jira Base URL</label>
                  <input
                    placeholder={
                      jiraAuthType === 'pat_bearer'
                        ? 'https://jira.perusahaan-anda.com'
                        : 'https://perusahaan-anda.atlassian.net'
                    }
                    value={jiraBaseUrl}
                    onChange={(e) => setJiraBaseUrl(e.target.value)}
                  />
                </div>
                {jiraAuthType === 'cloud_basic' && (
                  <div className="field">
                    <label>Email Akun Atlassian</label>
                    <input
                      placeholder="nama@email.com"
                      value={jiraEmail}
                      onChange={(e) => setJiraEmail(e.target.value)}
                    />
                  </div>
                )}
                <div className={`field ${jiraAuthType === 'pat_bearer' ? 'full' : ''}`}>
                  <label>
                    {jiraAuthType === 'pat_bearer' ? 'Personal Access Token (PAT)' : 'Jira API Token'}{' '}
                    {config.hasJiraApiToken ? '(Sudah tersimpan)' : ''}
                  </label>
                  <input
                    type="password"
                    placeholder={
                      config.hasJiraApiToken
                        ? '•••••••• (kosongkan jika tidak ganti)'
                        : jiraAuthType === 'pat_bearer'
                          ? 'Tempel Jira PAT Anda di sini'
                          : 'ATATT3x...'
                    }
                    value={jiraApiToken}
                    onChange={(e) => setJiraApiToken(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Project Key</label>
                  <input
                    placeholder="SCRUM"
                    value={jiraProjectKey}
                    onChange={(e) => setJiraProjectKey(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Issue Type</label>
                  <input
                    placeholder="Task"
                    value={jiraIssueType}
                    onChange={(e) => setJiraIssueType(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>

          {statusMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 8,
                fontSize: 13,
                background: statusMsg.ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                border: `1px solid ${statusMsg.ok ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`,
                color: statusMsg.ok ? '#6ee7b7' : '#fca5a5',
              }}
            >
              {statusMsg.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            {jiraMode === 'cloud' ? (
              <button className="btn" onClick={testJiraConnection} disabled={testingJira}>
                {testingJira ? 'Menghubungkan...' : 'Test Koneksi Jira'}
              </button>
            ) : (
              <span />
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn" onClick={onClose}>
                Batal
              </button>
              <button className="btn btn-primary" onClick={saveSettings} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
