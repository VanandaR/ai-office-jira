import type { Response } from 'express';
import type {
  AgentRole,
  AgentState,
  AgentStatus,
  JiraIssue,
  LogEntry,
  OfficeSnapshot,
  OfficeZone,
  WorkflowRunState,
} from '../shared/types.js';

function createInitialAgents(): Record<AgentRole, AgentStatus> {
  return {
    pm: {
      id: 'pm',
      name: 'Maya',
      title: 'Product Manager',
      state: 'idle',
      zone: 'pm_desk',
      targetZone: 'pm_desk',
      thought: 'Siap membuat task Jira dari kebutuhan kamu.',
      color: '#6366f1',
    },
    dev: {
      id: 'dev',
      name: 'Raka',
      title: 'Software Engineer',
      state: 'idle',
      zone: 'dev_desk',
      targetZone: 'dev_desk',
      thought: 'Menunggu task dari Jira untuk dikerjakan.',
      color: '#06b6d4',
    },
    qa: {
      id: 'qa',
      name: 'Sinta',
      title: 'QA Tester',
      state: 'idle',
      zone: 'qa_desk',
      targetZone: 'qa_desk',
      thought: 'Siap menguji kode & melaporkan hasil ke Jira.',
      color: '#f59e0b',
    },
  };
}

class OfficeBus {
  private agents: Record<AgentRole, AgentStatus> = createInitialAgents();
  private workflow: WorkflowRunState = {
    running: false,
    runId: null,
    goal: '',
    currentStage: 'idle',
    attempt: 0,
    maxRetries: 2,
    changedFiles: [],
  };
  private logs: LogEntry[] = [];
  private issues: JiraIssue[] = [];
  private clients: Set<Response> = new Set();

  addClient(res: Response): void {
    this.clients.add(res);
    this.sendTo(res, 'snapshot', this.getSnapshot());
  }

  removeClient(res: Response): void {
    this.clients.delete(res);
  }

  private sendTo(res: Response, event: string, data: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private broadcast(event: string, data: unknown): void {
    for (const client of this.clients) {
      try {
        this.sendTo(client, event, data);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  getSnapshot(): OfficeSnapshot {
    return {
      agents: structuredClone(this.agents),
      workflow: structuredClone(this.workflow),
      issues: structuredClone(this.issues),
      logs: [...this.logs],
    };
  }

  getWorkflow(): WorkflowRunState {
    return this.workflow;
  }

  setIssues(issues: JiraIssue[]): void {
    this.issues = issues;
    this.broadcast('issues', this.issues);
  }

  setWorkflow(patch: Partial<WorkflowRunState>): void {
    this.workflow = { ...this.workflow, ...patch };
    this.broadcast('workflow', this.workflow);
  }

  setAgent(id: AgentRole, patch: Partial<AgentStatus>): void {
    this.agents[id] = { ...this.agents[id], ...patch };
    this.broadcast('agent', this.agents[id]);
  }

  async moveAgent(
    id: AgentRole,
    targetZone: OfficeZone,
    nextState: AgentState,
    thought: string,
    ticketKey?: string,
    walkDelayMs = 650
  ): Promise<void> {
    const current = this.agents[id];
    if (current.zone !== targetZone) {
      this.setAgent(id, {
        targetZone,
        state: 'walking',
        thought,
        ...(ticketKey !== undefined ? { currentTicketKey: ticketKey } : {}),
      });
      await new Promise((r) => setTimeout(r, walkDelayMs));
    }
    this.setAgent(id, {
      zone: targetZone,
      targetZone,
      state: nextState,
      thought,
      ...(ticketKey !== undefined ? { currentTicketKey: ticketKey } : {}),
    });
  }

  log(
    agent: AgentRole | 'system',
    type: LogEntry['type'],
    message: string,
    detail?: string
  ): void {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      agent,
      type,
      message,
      detail,
    };
    this.logs.push(entry);
    if (this.logs.length > 200) {
      this.logs = this.logs.slice(-200);
    }
    this.broadcast('log', entry);
  }

  resetAgentsToIdle(): void {
    this.agents = createInitialAgents();
    this.broadcast('snapshot', this.getSnapshot());
  }

  clearLogs(): void {
    this.logs = [];
    this.broadcast('snapshot', this.getSnapshot());
  }
}

export const officeBus = new OfficeBus();
