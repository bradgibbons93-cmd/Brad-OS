import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { api, type ChatTurn } from '../api';
import { useRefresh } from '../hooks';
import { Spring, prefersReducedMotion, project, rubberband } from '../lib/spring';

const KEY = 'bos:talk-to-brad';
const load = (): ChatTurn[] => {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** The floating "Talk to Brad" chat, on every page. History lives in this tab only. */
export function TalkToBrad({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [turns, setTurns] = useState<ChatTurn[]>(load);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const refresh = useRefresh();

  // ── Motion: one spring value p (0 closed → 1 open) drives the button, the panel and the scrim.
  // It starts from wherever it is, so the panel can be grabbed or reversed mid-flight.
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(open);
  const spring = useRef<Spring | null>(null);
  const drag = useRef<{ id: number; startY: number; startP: number; h: number; hist: { y: number; t: number }[] } | null>(null);
  if (!spring.current) {
    spring.current = new Spring(
      0,
      (v) => rootRef.current?.style.setProperty('--p', String(v)),
      (v) => v <= 0.001 && setShown(false),
    );
  }
  const animateTo = useCallback((target: number, velocity?: number, fromFlick = false) => {
    if (prefersReducedMotion()) return spring.current!.set(target), target === 0 && setShown(false);
    // Critically damped by default; a touch of bounce only when a flick carried momentum.
    spring.current!.to(target, { damping: fromFlick ? 0.8 : 1, response: fromFlick ? 0.3 : 0.38, velocity });
  }, []);
  useEffect(() => {
    if (open) setShown(true);
    else animateTo(0);
  }, [open, animateTo]);
  useLayoutEffect(() => {
    rootRef.current?.style.setProperty('--p', String(spring.current!.value));
    if (shown && open) animateTo(1);
  }, [shown, open, animateTo]);
  useEffect(() => () => spring.current?.stop(), []);

  const sheetHeight = () => (panelRef.current?.offsetHeight ?? 500) + 24;
  const onDragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    spring.current!.stop(); // grab it where it is, even mid-animation
    drag.current = { id: e.pointerId, startY: e.clientY, startP: spring.current!.value, h: sheetHeight(), hist: [{ y: e.clientY, t: e.timeStamp }] };
  };
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.hist.push({ y: e.clientY, t: e.timeStamp });
    if (d.hist.length > 6) d.hist.shift();
    let y = (1 - d.startP) * d.h + (e.clientY - d.startY); // 1:1 with the finger, from where it was grabbed
    if (y < 0) y = -rubberband(-y, d.h); // pulling up past open resists
    spring.current!.set(1 - y / d.h);
  };
  const onDragEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const a = d.hist[0], b = d.hist[d.hist.length - 1];
    const v = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0; // px/s, + is down
    const y = (1 - spring.current!.value) * d.h;
    const close = y + project(v) > d.h / 2; // decide from where the flick is heading, not where it let go
    animateTo(close ? 0 : 1, -v / d.h, Math.abs(v) > 300);
    if (close) onOpenChange(false);
  };

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-30)));
    } catch {
      /* ignore */
    }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && open && onOpenChange(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const send = async (msg = text) => {
    const body = msg.trim();
    if (!body || busy) return;
    const next = [...turns, { role: 'user' as const, content: body }];
    setTurns(next);
    setText('');
    setErr('');
    setBusy(true);
    try {
      const r = await api.chat(next.slice(-20));
      setTurns([...next, { role: 'assistant', content: r.reply }]);
      if (r.mode === 'inbox') refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className={`brad-root ${shown ? 'shown' : ''}`}>
      <button
        className="brad-fab"
        onClick={() => onOpenChange(true)}
        aria-label="Talk to Brad"
        tabIndex={open ? -1 : 0}
        aria-hidden={open}
      >
        <MessageCircle /> Talk to Brad
      </button>
      {shown && <div className="brad-scrim" onClick={() => onOpenChange(false)} aria-hidden />}
      {shown && (
        <div ref={panelRef} className="brad-panel" role="dialog" aria-label="Talk to Brad">
          <div
            className="brad-panel-head"
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
          >
            <span className="brad-grabber" aria-hidden />
            <div>
              <div className="kicker">Your twin</div>
              <h3>Talk to Brad</h3>
            </div>
            <span className="spacer" />
            {turns.length > 0 && (
              <button className="btn ghost sm" onClick={() => (setTurns([]), setErr(''))}>
                Clear
              </button>
            )}
            <button className="btn ghost icon" onClick={() => onOpenChange(false)} aria-label="Close chat">
              <X />
            </button>
          </div>
          <div className="brad-msgs" ref={listRef}>
            {turns.length === 0 && (
              <div className="brad-empty">
                <p>Ask me anything about your projects, tasks or today.</p>
                <div className="brad-suggest">
                  {['What’s my one thing today?', 'Where is Runnit at?', 'What’s overdue?'].map((q) => (
                    <button key={q} onClick={() => send(q)}>{q}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={`brad-msg ${t.role}`}>{t.content}</div>
            ))}
            {busy && <div className="brad-msg assistant typing"><i /><i /><i /></div>}
            {err && <div className="brad-err">{err}</div>}
          </div>
          <form
            className="brad-input"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              placeholder="Message Brad…"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), send());
              }}
              aria-label="Message"
            />
            <button className="btn primary icon" type="submit" disabled={!text.trim() || busy} aria-label="Send">
              <Send />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
