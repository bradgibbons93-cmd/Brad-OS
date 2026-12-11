import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { api, type ChatTurn } from '../api';
import { useRefresh } from '../hooks';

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
    <>
      {!open && (
        <button className="brad-fab" onClick={() => onOpenChange(true)} aria-label="Talk to Brad">
          <MessageCircle /> Talk to Brad
        </button>
      )}
      {open && (
        <div className="brad-panel" role="dialog" aria-label="Talk to Brad">
          <div className="brad-panel-head">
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
    </>
  );
}
