import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentRole, AppConfig, JiraComment, JiraIssue } from '../shared/types.js';

const LOCAL_JIRA_PATH = path.join(process.cwd(), 'data', 'local-jira.json');

interface LocalJiraStore {
  counter: number;
  issues: JiraIssue[];
}

async function readLocalStore(): Promise<LocalJiraStore> {
  try {
    const raw = await fs.readFile(LOCAL_JIRA_PATH, 'utf8');
    return JSON.parse(raw) as LocalJiraStore;
  } catch {
    return { counter: 0, issues: [] };
  }
}

async function writeLocalStore(store: LocalJiraStore): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_JIRA_PATH), { recursive: true });
  await fs.writeFile(LOCAL_JIRA_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function buildAuthHeader(config: AppConfig): string {
  const secret = (config.jiraApiToken || '').trim();
  if (config.jiraAuthType === 'pat_bearer') {
    return `Bearer ${secret}`;
  }
  const token = Buffer.from(`${config.jiraEmail.trim()}:${secret}`).toString('base64');
  return `Basic ${token}`;
}

function getApiPrefix(config: AppConfig): string {
  return config.jiraAuthType === 'pat_bearer' ? '/rest/api/2' : '/rest/api/3';
}

function toAdfDocument(text: string): Record<string, unknown> {
  const lines = text.split(/\r?\n/);
  const content: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: line }],
    });
  }
  if (content.length === 0) {
    content.push({ type: 'paragraph', content: [{ type: 'text', text: '-' }] });
  }
  return { type: 'doc', version: 1, content };
}

function extractTextFromAdf(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return '';
  const obj = node as { text?: string; content?: unknown[] };
  if (typeof obj.text === 'string') return obj.text;
  if (Array.isArray(obj.content)) {
    return obj.content.map(extractTextFromAdf).filter(Boolean).join('\n');
  }
  return '';
}

function hasCloudCredentials(config: AppConfig): boolean {
  const hasBase = Boolean(config.jiraBaseUrl?.trim() && config.jiraApiToken?.trim() && config.jiraProjectKey?.trim());
  if (!hasBase) return false;
  if (config.jiraAuthType === 'pat_bearer') return true;
  return Boolean(config.jiraEmail?.trim());
}

export interface CreateIssueInput {
  summary: string;
  description: string;
  acceptanceCriteria: string[];
  priority?: 'Low' | 'Medium' | 'High';
  assignee?: string;
}

export class JiraService {
  async testCloudConnection(config: AppConfig): Promise<{
    ok: boolean;
    message: string;
    user?: string;
    projectName?: string;
  }> {
    if (!hasCloudCredentials(config)) {
      return {
        ok: false,
        message:
          config.jiraAuthType === 'pat_bearer'
            ? 'Lengkapi Jira Base URL, PAT (Token), dan Project Key terlebih dahulu.'
            : 'Lengkapi Jira Base URL, Email, API Token, dan Project Key terlebih dahulu.',
      };
    }

    const base = config.jiraBaseUrl.trim().replace(/\/+$/, '');
    const api = getApiPrefix(config);
    const headers = {
      Authorization: buildAuthHeader(config),
      Accept: 'application/json',
    };

    const meRes = await fetch(`${base}${api}/myself`, { headers });
    if (!meRes.ok) {
      const err = await meRes.text();
      return { ok: false, message: `Gagal login Jira (${meRes.status}): ${err.slice(0, 200)}` };
    }
    const me = (await meRes.json()) as { displayName?: string; emailAddress?: string; name?: string };

    const projRes = await fetch(
      `${base}${api}/project/${encodeURIComponent(config.jiraProjectKey.trim())}`,
      { headers }
    );
    if (!projRes.ok) {
      return {
        ok: false,
        message: `Login berhasil sebagai ${me.displayName || me.name}, tapi project "${config.jiraProjectKey}" tidak ditemukan (${projRes.status}).`,
      };
    }
    const proj = (await projRes.json()) as { name?: string; key?: string };
    return {
      ok: true,
      message: `Terhubung ke Jira (${proj.name || proj.key}) sebagai ${me.displayName || me.name || me.emailAddress}`,
      user: me.displayName || me.name,
      projectName: proj.name,
    };
  }

  async listIssues(config: AppConfig): Promise<{ issues: JiraIssue[]; modeUsed: 'local' | 'cloud'; warning?: string }> {
    if (config.jiraMode === 'cloud' && hasCloudCredentials(config)) {
      try {
        const base = config.jiraBaseUrl.trim().replace(/\/+$/, '');
        const api = getApiPrefix(config);
        const jql = `project = "${config.jiraProjectKey.trim()}" ORDER BY updated DESC`;
        const searchPath = config.jiraAuthType === 'pat_bearer' ? `${api}/search` : `${api}/search/jql`;
        const url = `${base}${searchPath}?jql=${encodeURIComponent(
          jql
        )}&maxResults=25&fields=summary,description,status,priority,issuetype,assignee,comment,created,updated`;

        const res = await fetch(url, {
          headers: {
            Authorization: buildAuthHeader(config),
            Accept: 'application/json',
          },
        });

        if (!res.ok) {
          throw new Error(`Jira search failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
        }

        const data = (await res.json()) as {
          issues?: Array<{
            key: string;
            fields: {
              summary?: string;
              description?: unknown;
              status?: { name?: string };
              priority?: { name?: string };
              issuetype?: { name?: string };
              assignee?: { displayName?: string } | null;
              comment?: {
                comments?: Array<{
                  id: string;
                  author?: { displayName?: string };
                  body?: unknown;
                  created?: string;
                }>;
              };
              created?: string;
              updated?: string;
            };
          }>;
        };

        const mapped: JiraIssue[] = (data.issues || []).map((item) => ({
          key: item.key,
          summary: item.fields.summary || item.key,
          description: extractTextFromAdf(item.fields.description),
          acceptanceCriteria: [],
          status: item.fields.status?.name || 'To Do',
          priority: (['Low', 'Medium', 'High'].includes(item.fields.priority?.name || '')
            ? item.fields.priority?.name
            : 'Medium') as 'Low' | 'Medium' | 'High',
          issueType: item.fields.issuetype?.name || 'Task',
          assignee: item.fields.assignee?.displayName || 'AI Office',
          comments: (item.fields.comment?.comments || []).map((c) => ({
            id: c.id,
            author: c.author?.displayName || 'Jira User',
            body: extractTextFromAdf(c.body),
            createdAt: c.created || new Date().toISOString(),
          })),
          createdAt: item.fields.created || new Date().toISOString(),
          updatedAt: item.fields.updated || new Date().toISOString(),
          url: `${base}/browse/${item.key}`,
        }));

        return { issues: mapped, modeUsed: 'cloud' };
      } catch (err) {
        const local = await readLocalStore();
        return {
          issues: local.issues,
          modeUsed: 'local',
          warning: `Fallback ke Local Jira: ${(err as Error).message}`,
        };
      }
    }

    const local = await readLocalStore();
    return { issues: local.issues, modeUsed: 'local' };
  }

  async createIssue(
    config: AppConfig,
    input: CreateIssueInput
  ): Promise<{ issue: JiraIssue; modeUsed: 'local' | 'cloud'; warning?: string }> {
    const fullDescription = [
      input.description,
      '',
      'Acceptance Criteria:',
      ...input.acceptanceCriteria.map((ac, idx) => `${idx + 1}. ${ac}`),
    ].join('\n');

    if (config.jiraMode === 'cloud' && hasCloudCredentials(config)) {
      try {
        const base = config.jiraBaseUrl.trim().replace(/\/+$/, '');
        const api = getApiPrefix(config);
        const isV2 = config.jiraAuthType === 'pat_bearer';
        const res = await fetch(`${base}${api}/issue`, {
          method: 'POST',
          headers: {
            Authorization: buildAuthHeader(config),
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            fields: {
              project: { key: config.jiraProjectKey.trim() },
              summary: input.summary,
              description: isV2 ? fullDescription : toAdfDocument(fullDescription),
              issuetype: { name: config.jiraIssueType || 'Task' },
            },
          }),
        });

        if (!res.ok) {
          throw new Error(`Create issue failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
        }

        const created = (await res.json()) as { key: string };
        const now = new Date().toISOString();
        const issue: JiraIssue = {
          key: created.key,
          summary: input.summary,
          description: input.description,
          acceptanceCriteria: input.acceptanceCriteria,
          status: 'To Do',
          priority: input.priority || 'Medium',
          issueType: config.jiraIssueType || 'Task',
          assignee: input.assignee || 'Raka (AI Dev)',
          comments: [],
          createdAt: now,
          updatedAt: now,
          url: `${base}/browse/${created.key}`,
        };
        return { issue, modeUsed: 'cloud' };
      } catch (err) {
        const localIssue = await this.createLocalIssue(config, input);
        return {
          issue: localIssue,
          modeUsed: 'local',
          warning: `Jira Cloud gagal, memakai Local Simulator: ${(err as Error).message}`,
        };
      }
    }

    const localIssue = await this.createLocalIssue(config, input);
    return { issue: localIssue, modeUsed: 'local' };
  }

  private async createLocalIssue(config: AppConfig, input: CreateIssueInput): Promise<JiraIssue> {
    const store = await readLocalStore();
    store.counter += 1;
    const prefix = (config.jiraProjectKey || 'LOCAL').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'LOCAL';
    const now = new Date().toISOString();
    const issue: JiraIssue = {
      key: `${prefix}-${store.counter}`,
      summary: input.summary,
      description: input.description,
      acceptanceCriteria: input.acceptanceCriteria,
      status: 'To Do',
      priority: input.priority || 'Medium',
      issueType: config.jiraIssueType || 'Task',
      assignee: input.assignee || 'Raka (AI Dev)',
      comments: [],
      createdAt: now,
      updatedAt: now,
    };
    store.issues.unshift(issue);
    await writeLocalStore(store);
    return issue;
  }

  async transitionIssue(
    config: AppConfig,
    issueKey: string,
    targetStatuses: string[],
    modeOverride?: 'local' | 'cloud'
  ): Promise<{ newStatus: string }> {
    const mode = modeOverride || (config.jiraMode === 'cloud' && hasCloudCredentials(config) ? 'cloud' : 'local');
    const desired = targetStatuses[0] || 'In Progress';

    if (mode === 'cloud') {
      const base = config.jiraBaseUrl.trim().replace(/\/+$/, '');
      const api = getApiPrefix(config);
      const tRes = await fetch(`${base}${api}/issue/${encodeURIComponent(issueKey)}/transitions`, {
        headers: {
          Authorization: buildAuthHeader(config),
          Accept: 'application/json',
        },
      });
      if (tRes.ok) {
        const tData = (await tRes.json()) as {
          transitions?: Array<{ id: string; name: string; to?: { name?: string } }>;
        };
        const list = tData.transitions || [];
        const match = list.find((tr) => {
          const cand = (tr.to?.name || tr.name || '').toLowerCase();
          return targetStatuses.some((s) => cand.includes(s.toLowerCase()));
        });
        if (match) {
          await fetch(`${base}${api}/issue/${encodeURIComponent(issueKey)}/transitions`, {
            method: 'POST',
            headers: {
              Authorization: buildAuthHeader(config),
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ transition: { id: match.id } }),
          });
          return { newStatus: match.to?.name || match.name };
        }
      }
      return { newStatus: desired };
    }

    const store = await readLocalStore();
    const found = store.issues.find((i) => i.key === issueKey);
    if (found) {
      found.status = desired;
      found.updatedAt = new Date().toISOString();
      await writeLocalStore(store);
    }
    return { newStatus: desired };
  }

  async addComment(
    config: AppConfig,
    issueKey: string,
    author: string,
    role: AgentRole | 'user',
    body: string,
    modeOverride?: 'local' | 'cloud'
  ): Promise<JiraComment> {
    const mode = modeOverride || (config.jiraMode === 'cloud' && hasCloudCredentials(config) ? 'cloud' : 'local');
    const formattedBody = `[${author}]\n${body}`;
    const comment: JiraComment = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author,
      role,
      body,
      createdAt: new Date().toISOString(),
    };

    if (mode === 'cloud') {
      const base = config.jiraBaseUrl.trim().replace(/\/+$/, '');
      const api = getApiPrefix(config);
      const isV2 = config.jiraAuthType === 'pat_bearer';
      const res = await fetch(`${base}${api}/issue/${encodeURIComponent(issueKey)}/comment`, {
        method: 'POST',
        headers: {
          Authorization: buildAuthHeader(config),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          body: isV2 ? formattedBody : toAdfDocument(formattedBody),
        }),
      });
      if (!res.ok) {
        throw new Error(`Gagal kirim komentar ke Jira (${res.status})`);
      }
      return comment;
    }

    const store = await readLocalStore();
    const found = store.issues.find((i) => i.key === issueKey);
    if (found) {
      found.comments.push(comment);
      found.updatedAt = new Date().toISOString();
      await writeLocalStore(store);
    }
    return comment;
  }

  async clearLocalIssues(): Promise<void> {
    await writeLocalStore({ counter: 0, issues: [] });
  }
}

export const jiraService = new JiraService();
