import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, MessageCircle, RotateCcw, Send, Sparkles, X } from 'lucide-react';

const STARTERS = [
  'How to book a ticket?',
  "Dhaka to Cox's Bazar price",
  'Best path Rajshahi to Tangail',
  'Any active promo offers?',
  'Best time with least traffic',
  'Custom vacation charter price',
];

const INTENT_LABELS = {
  BOOK_TICKET: 'Booking guide',
  ROUTE_PRICE: 'Route & fare',
  BEST_PATH: 'Best route',
  OFFERS: 'Promo offers',
  TRAFFIC_TIME: 'Traffic forecast',
  CHARTER_TRIP: 'Custom charter',
  CANCEL_REFUND: 'Cancel & refund',
  AMENITIES: 'Amenities',
  LIVE_TRACKING: 'Live tracking',
  GREETING: 'Assistant',
  HELP: 'Suggestions',
};

function makeWelcomeMessage() {
  return {
    id: 'welcome',
    role: 'bot',
    text: 'Hi! I can help you search routes, check ticket fares, compare the shortest path, find active offers, or estimate a custom vacation charter.',
    intent: 'GREETING',
    confidence: null,
    actions: [],
    suggestions: STARTERS.slice(0, 4),
  };
}

// Parse inline **bold** and *italic* safely without dangerouslySetInnerHTML.
function renderInline(line, keyPrefix) {
  const parts = String(line || '').split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
      return <strong key={`${keyPrefix}-${i}`}>{p.slice(2, -2)}</strong>;
    }
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) {
      return <em key={`${keyPrefix}-${i}`}>{p.slice(1, -1)}</em>;
    }
    return <span key={`${keyPrefix}-${i}`}>{p}</span>;
  });
}

function FormattedReply({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="assistant-text">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="assistant-spacer" />;
        const isBullet = line.startsWith('• ') || line.startsWith('- ');
        const isNumbered = /^\d+\.\s/.test(line);
        if (isBullet) {
          return (
            <div key={i} className="assistant-bullet">
              <span className="assistant-dot" aria-hidden="true" />
              <span>{renderInline(line.slice(2), `b${i}`)}</span>
            </div>
          );
        }
        if (isNumbered) {
          const match = line.match(/^(\d+)\.\s+(.*)$/);
          return (
            <div key={i} className="assistant-step">
              <span className="assistant-step-num">{match[1]}</span>
              <span>{renderInline(match[2], `n${i}`)}</span>
            </div>
          );
        }
        return <p key={i} className="assistant-line">{renderInline(line, `p${i}`)}</p>;
      })}
    </div>
  );
}

export default function AssistantChat() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState([makeWelcomeMessage()]);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function sendQuery(raw) {
    const text = String(raw || '').trim();
    if (!text || sending) return;
    setInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text }]);
    setSending(true);
    try {
      const from = typeof router.query.from === 'string' ? router.query.from : undefined;
      const to = typeof router.query.to === 'string' ? router.query.to : undefined;
      const r = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, from, to }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not reach assistant');
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: 'bot',
          text: data.reply,
          intent: data.intent,
          confidence: Number(data.confidence) > 0 ? Number(data.confidence) : null,
          actions: data.actions || [],
          suggestions: data.suggestions || [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'bot',
          text: 'Sorry, I could not load live data right now. Please try again in a moment.',
          intent: null,
          confidence: null,
          actions: [],
          suggestions: STARTERS.slice(0, 3),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function resetChat() {
    setInput('');
    setMessages([makeWelcomeMessage()]);
    inputRef.current?.focus();
  }

  const lastId = messages[messages.length - 1]?.id;

  return (
    <div className="assistant-root" aria-live="polite">
      {open && (
        <section className="assistant-panel card" aria-label="Bookify AI assistant">
          <header className="assistant-head">
            <div className="assistant-head-left">
              <span className="assistant-avatar" aria-hidden="true"><Bot size={18} /></span>
              <div className="assistant-head-text">
                <strong className="assistant-title">Bookify Assistant</strong>
                <span className="assistant-subtitle"><Sparkles size={11} aria-hidden="true" /> Smart local AI · Instant answers</span>
              </div>
            </div>
            <div className="assistant-head-actions">
              {messages.length > 1 && (
                <button
                  type="button"
                  className="assistant-icon-btn"
                  title="New conversation"
                  aria-label="Start new conversation"
                  onClick={resetChat}
                >
                  <RotateCcw size={15} />
                </button>
              )}
              <button
                type="button"
                className="assistant-icon-btn"
                title="Close (Esc)"
                aria-label="Close assistant"
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
          </header>

          <div className="assistant-body">
            {messages.map((m) => (
              <div key={m.id} className={`assistant-item assistant-item-${m.role}`}>
                <div className={`assistant-msg assistant-msg-${m.role}`}>
                  {m.role === 'bot' ? <FormattedReply text={m.text} /> : <p className="assistant-line">{m.text}</p>}
                  {m.actions?.length > 0 && (
                    <div className="assistant-actions">
                      {m.actions.map((a) => (
                        <Link key={a.href + a.label} href={a.href} className="assistant-action-link" onClick={() => setOpen(false)}>
                          <span>{a.label}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  )}
                  {m.role === 'bot' && m.intent && m.intent !== 'GREETING' && (
                    <div className="assistant-meta-row">
                      <span className="assistant-tag">{INTENT_LABELS[m.intent] || 'Assistant'}</span>
                      {m.confidence && <span className="assistant-meta">{m.confidence}% match</span>}
                    </div>
                  )}
                </div>

                {m.role === 'bot' && m.suggestions?.length > 0 && m.id === lastId && !sending && (
                  <div className="assistant-suggestions" aria-label="Suggested questions">
                    {m.suggestions.map((s) => (
                      <button key={s} type="button" className="assistant-chip" onClick={() => sendQuery(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <div className="assistant-item assistant-item-bot">
                <div className="assistant-msg assistant-msg-bot assistant-typing">
                  <span className="assistant-pulse" aria-hidden="true" />
                  <span>Checking routes &amp; live info…</span>
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="assistant-form"
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery(input);
            }}
          >
            <input
              ref={inputRef}
              type="text"
              className="input assistant-input"
              placeholder="Ask route, fare, offers or charter..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              aria-label="Ask Bookify Assistant"
            />
            <button
              type="submit"
              className="btn btn-primary btn-small assistant-send"
              disabled={sending || !input.trim()}
              aria-label="Send message"
            >
              <Send size={15} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="assistant-fab btn btn-primary"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? 'Close Bookify Assistant' : 'Open Bookify Assistant'}
      >
        {open ? <X size={18} /> : <MessageCircle size={18} />}
        <span>{open ? 'Close' : 'Ask Bookify AI'}</span>
      </button>
    </div>
  );
}
