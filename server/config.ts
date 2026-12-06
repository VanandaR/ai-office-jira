import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import type { AppConfig, PublicAppConfig } from '../shared/types.js';

dotenv.config();

const ROOT_DIR = path.resolve(process.cwd());
const DATA_DIR = path.join(ROOT_DIR, 'data');
const RUNTIME_CONFIG_PATH = path.join(DATA_DIR, 'runtime-config.json');
export const DEFAULT_SAMPLE_REPO = path.join(ROOT_DIR, 'sample-workspace');

const defaultConfig: AppConfig = {
  targetRepoPath: process.env.TARGET_REPO_PATH?.trim() || DEFAULT_SAMPLE_REPO,
  testCommand: 'npm test',
  maxRetries: 2,
  llmProvider: (process.env.LLM_PROVIDER as AppConfig['llmProvider']) || 'demo',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
  ollamaModel: process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b',
  jiraMode: (process.env.JIRA_MODE as AppConfig['jiraMode']) || 'local',
  jiraAuthType: (process.env.JIRA_AUTH_TYPE as AppConfig['jiraAuthType']) || 'cloud_basic',
  jiraBaseUrl: process.env.JIRA_BASE_URL || '',
  jiraEmail: process.env.JIRA_EMAIL || '',
  jiraApiToken: process.env.JIRA_API_TOKEN || '',
  jiraProjectKey: process.env.JIRA_PROJECT_KEY || 'SCRUM',
  jiraIssueType: process.env.JIRA_ISSUE_TYPE || 'Task',
};

let currentConfig: AppConfig = { ...defaultConfig };

export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await fs.readFile(RUNTIME_CONFIG_PATH, 'utf8');
    const saved = JSON.parse(raw) as Partial<AppConfig>;
    currentConfig = {
      ...defaultConfig,
      ...saved,
      targetRepoPath: saved.targetRepoPath?.trim() || defaultConfig.targetRepoPath,
    };
  } catch {
    currentConfig = { ...defaultConfig };
  }
  return currentConfig;
}

export function getConfig(): AppConfig {
  return currentConfig;
}

export function toPublicConfig(cfg: AppConfig): PublicAppConfig {
  const { geminiApiKey, openaiApiKey, jiraApiToken, ...rest } = cfg;
  return {
    ...rest,
    hasGeminiApiKey: Boolean(geminiApiKey?.trim()),
    hasOpenaiApiKey: Boolean(openaiApiKey?.trim()),
    hasJiraApiToken: Boolean(jiraApiToken?.trim()),
  };
}

export async function updateConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const next: AppConfig = {
    ...currentConfig,
    ...patch,
    // Keep existing secrets if incoming value is empty string or undefined when omitted
    geminiApiKey:
      patch.geminiApiKey !== undefined && patch.geminiApiKey !== ''
        ? patch.geminiApiKey.trim()
        : patch.geminiApiKey === ''
          ? currentConfig.geminiApiKey
          : currentConfig.geminiApiKey,
    openaiApiKey:
      patch.openaiApiKey !== undefined && patch.openaiApiKey !== ''
        ? patch.openaiApiKey.trim()
        : currentConfig.openaiApiKey,
    jiraApiToken:
      patch.jiraApiToken !== undefined && patch.jiraApiToken !== ''
        ? patch.jiraApiToken.trim()
        : currentConfig.jiraApiToken,
    targetRepoPath: patch.targetRepoPath?.trim() || currentConfig.targetRepoPath || DEFAULT_SAMPLE_REPO,
    maxRetries: Math.max(0, Math.min(5, Number(patch.maxRetries ?? currentConfig.maxRetries))),
  };

  currentConfig = next;
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(RUNTIME_CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return currentConfig;
}
