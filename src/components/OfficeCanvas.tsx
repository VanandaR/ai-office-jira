import React, { useEffect, useRef } from 'react';
import type { AgentRole, AgentStatus, JiraIssue, OfficeZone } from '../../shared/types.ts';

interface OfficeCanvasProps {
  agents: Record<AgentRole, AgentStatus>;
  issues: JiraIssue[];
  selectedAgent: AgentRole | null;
  onSelectAgent: (role: AgentRole) => void;
}

const LOGICAL_W = 920;
const LOGICAL_H = 500;

const ZONE_COORDS: Record<OfficeZone, { x: number; y: number; label: string }> = {
  pm_desk: { x: 165, y: 185, label: 'PM Desk' },
  dev_desk: { x: 460, y: 365, label: 'Dev Station' },
  qa_desk: { x: 755, y: 185, label: 'QA Lab' },
  jira_board: { x: 460, y: 112, label: 'Jira Wall' },
  meeting_table: { x: 460, y: 235, label: 'Handoff Table' },
  coffee_corner: { x: 775, y: 390, label: 'Coffee Bar' },
};

const AGENT_OFFSETS: Record<AgentRole, { dx: number; dy: number }> = {
  pm: { dx: -26, dy: 0 },
  dev: { dx: 0, dy: 8 },
  qa: { dx: 26, dy: 0 },
};

export const OfficeCanvas: React.FC<OfficeCanvasProps> = ({
  agents,
  issues,
  selectedAgent,
  onSelectAgent,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const agentsRef = useRef(agents);
  const issuesRef = useRef(issues);
  const selectedRef = useRef(selectedAgent);

  agentsRef.current = agents;
  issuesRef.current = issues;
  selectedRef.current = selectedAgent;

  const spritePosRef = useRef<Record<AgentRole, { x: number; y: number }>>({
    pm: { x: ZONE_COORDS.pm_desk.x, y: ZONE_COORDS.pm_desk.y },
    dev: { x: ZONE_COORDS.dev_desk.x, y: ZONE_COORDS.dev_desk.y },
    qa: { x: ZONE_COORDS.qa_desk.x, y: ZONE_COORDS.qa_desk.y },
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startTime = performance.now();

    const render = (now: number) => {
      const t = (now - startTime) / 1000;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== LOGICAL_W * dpr || canvas.height !== LOGICAL_H * dpr) {
        canvas.width = LOGICAL_W * dpr;
        canvas.height = LOGICAL_H * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      drawFloorAndWalls(ctx);
      drawJiraBoardWall(ctx, issuesRef.current, t);
      drawFurniture(ctx, t, agentsRef.current);

      // Update positions & draw characters sorted by Y for depth
      const roles: AgentRole[] = ['pm', 'dev', 'qa'];
      const drawOrder = roles
        .map((role) => {
          const ag = agentsRef.current[role];
          const zonePos = ZONE_COORDS[ag.targetZone] || ZONE_COORDS.pm_desk;
          const off =
            ag.targetZone === 'meeting_table' ||
            ag.targetZone === 'jira_board' ||
            ag.targetZone === 'coffee_corner'
              ? AGENT_OFFSETS[role]
              : { dx: 0, dy: 0 };

          const tx = zonePos.x + off.dx;
          const ty = zonePos.y + off.dy;
          const pos = spritePosRef.current[role];
          const dx = tx - pos.x;
          const dy = ty - pos.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.8) {
            pos.x += dx * 0.08;
            pos.y += dy * 0.08;
          } else {
            pos.x = tx;
            pos.y = ty;
          }
          return { role, ag, pos, moving: dist > 2.5 };
        })
        .sort((a, b) => a.pos.y - b.pos.y);

      for (const item of drawOrder) {
        drawAgentCharacter(
          ctx,
          item.ag,
          item.pos.x,
          item.pos.y,
          item.moving,
          selectedRef.current === item.role,
          t
        );
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    let closest: { role: AgentRole; d: number } | null = null;
    (['pm', 'dev', 'qa'] as AgentRole[]).forEach((role) => {
      const p = spritePosRef.current[role];
      const d = Math.hypot(x - p.x, y - (p.y - 12));
      if (d < 42 && (!closest || d < closest.d)) {
        closest = { role, d };
      }
    });

    if (closest) {
      onSelectAgent((closest as { role: AgentRole }).role);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="office-canvas"
      title="Klik karakter AI untuk melihat detail aktivitasnya"
    />
  );
};

function drawFloorAndWalls(ctx: CanvasRenderingContext2D) {
  // Base background
  ctx.fillStyle = '#0c1222';
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // Top wall
  ctx.fillStyle = '#151f38';
  ctx.fillRect(0, 0, LOGICAL_W, 74);
  ctx.fillStyle = '#253358';
  ctx.fillRect(0, 74, LOGICAL_W, 4);

  // Subtle floor tile grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= LOGICAL_W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 78);
    ctx.lineTo(x, LOGICAL_H);
    ctx.stroke();
  }
  for (let y = 78; y <= LOGICAL_H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(LOGICAL_W, y);
    ctx.stroke();
  }

  // Center meeting rug
  roundRect(ctx, 340, 175, 240, 118, 18, 'rgba(99, 102, 241, 0.08)', 'rgba(99, 102, 241, 0.25)');
}

function drawJiraBoardWall(ctx: CanvasRenderingContext2D, issues: JiraIssue[], t: number) {
  // Wall Jira Monitor
  roundRect(ctx, 315, 10, 290, 56, 8, '#0b1020', '#3b82f6');
  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 11px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('JIRA WORKFLOW BOARD', 460, 26);

  const todo = issues.filter((i) => /to do|open|backlog/i.test(i.status)).length;
  const prog = issues.filter((i) => /progress/i.test(i.status)).length;
  const rev = issues.filter((i) => /review|test/i.test(i.status)).length;
  const done = issues.filter((i) => /done|closed|complete/i.test(i.status)).length;

  const cols = [
    { label: 'TO DO', count: todo, color: '#94a3b8', x: 355 },
    { label: 'IN PROG', count: prog, color: '#38bdf8', x: 425 },
    { label: 'QA/REV', count: rev, color: '#fbbf24', x: 495 },
    { label: 'DONE', count: done, color: '#34d399', x: 565 },
  ];

  cols.forEach((c) => {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(c.x - 28, 32, 56, 26);
    ctx.fillStyle = c.color;
    ctx.font = 'bold 11px JetBrains Mono, monospace';
    ctx.fillText(`${c.count}`, c.x, 45);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px Inter, sans-serif';
    ctx.fillText(c.label, c.x, 55);
  });

  // Blinking live indicator
  const pulse = 0.5 + 0.5 * Math.sin(t * 4);
  ctx.fillStyle = `rgba(52, 211, 153, ${0.4 + 0.6 * pulse})`;
  ctx.beginPath();
  ctx.arc(590, 20, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawFurniture(
  ctx: CanvasRenderingContext2D,
  t: number,
  agents: Record<AgentRole, AgentStatus>
) {
  // 1. PM Desk (Left)
  roundRect(ctx, 85, 118, 160, 60, 10, '#1e2745', '#6366f1');
  roundRect(ctx, 132, 128, 66, 26, 4, '#0f172a', '#818cf8');
  drawLabelPill(ctx, 165, 108, 'PM DESK · MAYA', '#6366f1');

  // Whiteboard near PM
  roundRect(ctx, 30, 18, 125, 42, 6, '#e2e8f0', '#64748b');
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 9px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('USER STORIES', 40, 34);
  ctx.fillStyle = '#6366f1';
  ctx.fillRect(40, 40, 42, 4);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(40, 48, 68, 4);

  // 2. QA Lab Desk (Right)
  roundRect(ctx, 675, 118, 160, 60, 10, '#1e2745', '#f59e0b');
  roundRect(ctx, 712, 128, 86, 26, 4, '#0f172a', '#fbbf24');
  if (agents.qa.state === 'running_tests') {
    const barW = 20 + ((t * 50) % 58);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(718, 138, barW, 6);
  }
  drawLabelPill(ctx, 755, 108, 'QA LAB · SINTA', '#f59e0b');

  // 3. Center Meeting / Handoff Table
  ctx.fillStyle = '#283554';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(460, 232, 68, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  drawLabelPill(ctx, 460, 280, 'HANDOFF TABLE', '#64748b');

  // 4. Dev Station (Bottom Center)
  roundRect(ctx, 355, 315, 210, 64, 10, '#1a2742', '#06b6d4');
  // Dual monitors
  roundRect(ctx, 395, 323, 58, 28, 4, '#07111e', '#22d3ee');
  roundRect(ctx, 467, 323, 58, 28, 4, '#07111e', '#22d3ee');
  if (agents.dev.state === 'writing_code') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#22d3ee' : '#34d399';
      const w = 18 + ((Math.sin(t * 6 + i) + 1) * 12);
      ctx.fillRect(402, 330 + i * 6, w, 3);
      ctx.fillRect(474, 330 + i * 6, 36 - w * 0.4, 3);
    }
  }
  drawLabelPill(ctx, 460, 412, 'DEV STATION · RAKA', '#06b6d4');

  // 5. Server Rack (Bottom Left)
  roundRect(ctx, 60, 335, 95, 110, 8, '#131b30', '#334155');
  for (let row = 0; row < 4; row++) {
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(70, 348 + row * 22, 75, 14);
    const ledOn = Math.sin(t * 5 + row * 1.7) > 0;
    ctx.fillStyle = ledOn ? '#10b981' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(78, 355 + row * 22, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  drawLabelPill(ctx, 107, 462, 'REPO & TEST RUNNER', '#475569');

  // 6. Coffee Corner (Bottom Right)
  roundRect(ctx, 700, 340, 150, 95, 12, '#1f2538', '#8b5cf6');
  roundRect(ctx, 795, 352, 40, 34, 6, '#334155', '#94a3b8');
  ctx.fillStyle = '#a855f7';
  ctx.fillRect(803, 360, 24, 12);
  // Steam particles
  for (let s = 0; s < 2; s++) {
    const sy = 348 - ((t * 14 + s * 10) % 18);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(810 + s * 8, sy);
    ctx.lineTo(813 + s * 8, sy - 6);
    ctx.stroke();
  }
  drawLabelPill(ctx, 775, 452, 'COFFEE LOUNGE', '#8b5cf6');

  // Decorative plants
  drawPlant(ctx, 42, 130);
  drawPlant(ctx, 875, 130);
  drawPlant(ctx, 250, 440);
}

function drawPlant(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#92400e';
  ctx.fillRect(x - 10, y + 6, 20, 14);
  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(x, y, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.arc(x - 7, y + 3, 8, 0, Math.PI * 2);
  ctx.arc(x + 7, y + 3, 8, 0, Math.PI * 2);
  ctx.fill();
}

function drawAgentCharacter(
  ctx: CanvasRenderingContext2D,
  ag: AgentStatus,
  x: number,
  y: number,
  moving: boolean,
  selected: boolean,
  t: number
) {
  const bob = moving ? Math.abs(Math.sin(t * 12)) * 4 : Math.sin(t * 2.5) * 1.2;
  const drawY = y - bob;

  // Selection ring
  if (selected) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 14, 20, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(x, y + 14, 15, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body
  roundRect(ctx, x - 11, drawY - 8, 22, 20, 7, ag.color, '#0f172a');

  // Head
  ctx.fillStyle = '#fde68a';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, drawY - 17, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair / Hat accent by role
  ctx.fillStyle = ag.id === 'pm' ? '#312e81' : ag.id === 'dev' ? '#0f172a' : '#78350f';
  ctx.beginPath();
  ctx.arc(x, drawY - 21, 11, Math.PI, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x - 4, drawY - 18, 2.5, 3);
  ctx.fillRect(x + 2, drawY - 18, 2.5, 3);

  // Name tag
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  roundRect(ctx, x - 28, y + 18, 56, 16, 6, 'rgba(15, 23, 42, 0.9)', ag.color);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 10px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ag.name, x, y + 29);

  // Thought / activity bubble when active
  if (ag.state !== 'idle' || selected) {
    const label = ag.thought.length > 36 ? `${ag.thought.slice(0, 35)}…` : ag.thought;
    ctx.font = '500 10px Inter, sans-serif';
    const textW = Math.min(220, Math.max(90, ctx.measureText(label).width + 18));
    const bx = Math.max(8, Math.min(LOGICAL_W - textW - 8, x - textW / 2));
    const by = drawY - 58;
    roundRect(ctx, bx, by, textW, 24, 8, '#11182c', ag.color);
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(label, bx + textW / 2, by + 15);
  }
}

function drawLabelPill(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string, color: string) {
  ctx.font = 'bold 10px Inter, sans-serif';
  const w = ctx.measureText(text).width + 16;
  roundRect(ctx, cx - w / 2, cy - 9, w, 18, 9, '#0f172a', color);
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, cy + 3.5);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
