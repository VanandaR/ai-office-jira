export type AgentRole = 'pm' | 'dev' | 'qa';

export type AgentState =
  | 'idle'
  | 'walking'
  | 'thinking'
  | 'writing_code'
  | 'running_tests'
  | 'syncing_jira'
  | 'discussing'
  | 'done'
  | 'error';

export type OfficeZone =
  | 'pm_desk'
  | 'dev_desk'
  | 'qa_desk'
  | 'jira_board'
  | 'meeting_table'
  | 'coffee_corner';

export interface AgentStatus {
  id: AgentRole;
  name: string;
  title: string;
  state: AgentState;
  zone: OfficeZone;
  targetZone: OfficeZone;
  thought: string;
  currentTicketKey?: string;
  color: string;
}

export type JiraMode = 'local' | 'cloud';
export type JiraAuthType = 'cloud_basic' | 'pat_bearer';
export type LLMProvider = 'demo' | 'gemini' | 'openai' | 'ollama';

export interface AppConfig {
  targetRepoPath: string;
  testCommand: string;
  maxRetries: number;
  llmProvider: LLMProvider;
  geminiApiKey?: string;
  geminiModel: string;
  openaiBaseUrl: string;
  openaiApiKey?: string;
  openaiModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  jiraMode: JiraMode;
  jiraAuthType: JiraAuthType;
  jiraBaseUrl: string;
  jiraEmail: string;
  jiraApiToken?: string;
  jiraProjectKey: string;
  jiraIssueType: string;
}

export interface PublicAppConfig extends Omit<AppConfig, 'geminiApiKey' | 'openaiApiKey' | 'jiraApiToken'> {
  hasGeminiApiKey: boolean;
  hasOpenaiApiKey: boolean;
  hasJiraApiToken: boolean;
}

export type JiraStatusName = 'To Do' | 'In Progress' | 'In Review' | 'Done';

export interface JiraComment {
  id: string;
  author: string;
  role?: AgentRole | 'user';
  body: string;
  createdAt: string;
}

export interface JiraIssue {
  key: string;
  summary: string;
  description: string;
  acceptanceCriteria: string[];
  status: string;
  priority: 'Low' | 'Medium' | 'High';
  issueType: string;
  assignee: string;
  comments: JiraComment[];
  updatedAt: string;
  createdAt: string;
  url?: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  agent: AgentRole | 'system';
  type: 'info' | 'tool' | 'jira' | 'error' | 'success' | 'handoff';
  message: string;
  detail?: string;
}

export interface WorkflowRunState {
  running: boolean;
  runId: string | null;
  goal: string;
  currentStage: 'idle' | 'pm' | 'dev' | 'qa' | 'completed' | 'failed';
  activeTicketKey?: string;
  attempt: number;
  maxRetries: number;
  changedFiles: string[];
  lastTestOutput?: string;
  testPassed?: boolean;
}

export interface OfficeSnapshot {
  agents: Record<AgentRole, AgentStatus>;
  workflow: WorkflowRunState;
  issues: JiraIssue[];
  logs: LogEntry[];
}
