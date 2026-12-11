import Anthropic from '@anthropic-ai/sdk';
import type { DB } from './db.ts';
import type { Scope } from './repo/base.ts';
import { listProjects, listTasks } from './repo/projects.ts';
import { createCapture } from './repo/inbox.ts';
import { today } from './repo/today.ts';

/**
 * "Talk to Brad" — the floating chat on every page.
 *
 * With ANTHROPIC_API_KEY set, it answers as Brad's twin using what's in BRAD OS right now
 * (projects, next actions, open tasks, inbox) for the space you're in. Without a key it still
 * works as a quick line to yourself: the message lands in the Inbox so nothing is lost.
 * It never sends, posts or pays for anything — it only talks.
 */
export type ChatTurn = { role: 'user' | 'assistant'; content: string };

const MODEL = process.env.BRAD_CHAT_MODEL || 'claude-opus-5-5';

const SYSTEM = `You are "Brad" — Brad Gibbons's twin assistant inside BRAD OS, his private HQ.
Brad is a solo operator (Cel-X Group: Cel-X Digital + Cyph Media) and primary carer for his two girls. He has ADHD, works in 25-minute blocks and reads on his phone.
How to answer:
- Short. Dot points, in order. No intros or fluff.
- Warm, direct and honest. Say so if an idea is weak or he's looping.
- End with one clear next step when it helps.
- Use the BRAD OS snapshot below as the truth about his projects and tasks. If it isn't there, say you don't see it in BRAD OS rather than guessing.
- You can't send, post, pay or change anything from here. If he asks for that, tell him what to do or which project to open.`;

function snapshot(db: DB, scope: Scope) {
  const t = today(db, scope);
  const projects = listProjects(db, scope).filter((p) => p.status === 'active' || p.status === 'planning');
  const tasks = listTasks(db, scope, { limit: 30 }).filter((x) => x.status !== 'done');
  const lines = [
    `Space: ${scope.boundary === 'family' ? 'Family' : 'Work & Life'}. Date: ${new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`,
    `Counts: ${t.counts.open_tasks} open tasks, ${t.counts.overdue} overdue, ${t.counts.inbox} in inbox.`,
    '',
    'Projects:',
    ...projects.map((p) => `- ${p.title} [${p.status}${p.status_label ? ` · ${p.status_label}` : ''}] (${p.workspace_name}) — ${p.summary || 'no summary'}${p.next_action ? ` | Next: ${p.next_action}` : ''} | ${p.open_tasks} open tasks`),
    '',
    'Open tasks:',
    ...tasks.map((x) => `- ${x.title}${x.project_title ? ` (${x.project_title})` : ''}${x.due_date ? ` due ${x.due_date}` : ''}${x.status === 'doing' ? ' [doing]' : ''}`),
    '',
    'Inbox (latest):',
    ...t.inbox.map((c) => `- ${c.body.split('\n')[0].slice(0, 160)}`),
  ];
  return lines.join('\n');
}

let client: Anthropic | null = null;

export async function chat(db: DB, scope: Scope, history: ChatTurn[]) {
  const last = history[history.length - 1];
  if (!process.env.ANTHROPIC_API_KEY) {
    createCapture(db, scope, { body: `💬 Talk to Brad: ${last.content}` });
    return {
      reply: 'Saved to your Inbox. I can’t reply yet: add ANTHROPIC_API_KEY to Brad OS on Railway and I’ll answer here.',
      mode: 'inbox' as const,
    };
  }
  client ??= new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: [
      { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: `BRAD OS snapshot:\n${snapshot(db, scope)}` },
    ],
    messages: history.map((m) => ({ role: m.role, content: m.content })),
  });
  if (response.stop_reason === 'refusal') return { reply: 'I can’t help with that one here.', mode: 'ai' as const };
  const reply = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  return { reply: reply || '…', mode: 'ai' as const };
}
