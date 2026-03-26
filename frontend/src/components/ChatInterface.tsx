import { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { Message } from '../types';

interface Props {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  briefLoading: boolean;
  onEventCreated: () => void;
}

const TOOL_LABELS: Record<string, string> = {
  get_calendar_events:     'Fetching events',
  analyze_meeting_patterns: 'Analyzing patterns',
  find_free_slots:          'Finding free slots',
  create_calendar_event:    'Creating event',
  delete_calendar_event:    'Deleting event',
  send_email:               'Sending email',
};

const SUGGESTIONS = [
  'Block tomorrow morning 9–11am for deep work',
  'Add a standup Mon/Wed/Fri at 9:30am',
  'How much time am I spending in meetings this week?',
  'Draft a scheduling email that protects my mornings',
];

export default function ChatInterface({ messages, setMessages, briefLoading, onEventCreated }: Props) {
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, toolStatus]);

  function autoResize() {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
  }

  async function sendMessage(text: string) {
    if (!text.trim() || isLoading || briefLoading) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text.trim(),
      timestamp: new Date(),
    };

    const assistantId = crypto.randomUUID();
    const assistantMsg: Message = {
      id: assistantId,
      role: 'assistant',
      content: '',
      isStreaming: true,
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMsg, assistantMsg]);
    setInput('');
    setIsLoading(true);
    setToolStatus(null);

    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    // Send the full conversation history (excluding the empty assistant placeholder)
    const history = [...messages, userMsg].map(m => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ messages: history }),
      });

      if (!res.ok) throw new Error('Request failed');
      if (!res.body) throw new Error('No response body');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let didCreateEvent = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const data = JSON.parse(line.slice(6)) as Record<string, unknown>;

            switch (data.type) {
              case 'text':
                fullText += data.text as string;
                setMessages(prev => prev.map(m =>
                  m.id === assistantId ? { ...m, content: fullText, isStreaming: true } : m
                ));
                break;

              case 'tool_start': {
                const labels = (data.tools as string[]).map(t => TOOL_LABELS[t] ?? t);
                setToolStatus(labels.join(', ') + '…');
                break;
              }

              case 'event_created':
              case 'event_deleted':
                didCreateEvent = true;
                break;

              case 'tool_end':
                setToolStatus(null);
                break;

              case 'done':
                setMessages(prev => prev.map(m =>
                  m.id === assistantId ? { ...m, isStreaming: false } : m
                ));
                break;

              case 'error':
                setMessages(prev => prev.map(m =>
                  m.id === assistantId
                    ? { ...m, content: 'Something went wrong. Please try again.', isStreaming: false }
                    : m
                ));
                break;
            }
          } catch {
            // ignore malformed SSE lines
          }
        }
      }

      // Refresh the calendar if an event was created
      if (didCreateEvent) onEventCreated();

    } catch {
      setMessages(prev => prev.map(m =>
        m.id === assistantId
          ? { ...m, content: 'Failed to connect. Make sure the backend is running.', isStreaming: false }
          : m
      ));
    } finally {
      setIsLoading(false);
      setToolStatus(null);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  }

  const isBusy = isLoading || briefLoading;
  const showWelcome = !briefLoading && messages.length === 0;

  return (
    <div className="chat-interface">
      <div className="chat-header">
        <h2>Calendar Agent</h2>
        <p>Ask anything about your schedule</p>
      </div>

      <div className="chat-messages">
        {briefLoading && messages.length === 0 && (
          <div className="welcome-state">
            <div className="brief-loading">
              <div className="mini-spinner" />
              <span>Analyzing your week…</span>
            </div>
          </div>
        )}

        {showWelcome && (
          <div className="welcome-state">
            <h3>What can I help you with?</h3>
            <p>Ask about your schedule, create events, or get help drafting scheduling emails.</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s, i) => (
                <button key={i} className="suggestion" onClick={() => sendMessage(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.length > 0 && (
          <>
            {messages.map(msg => (
              <div key={msg.id} className={`message ${msg.role}`}>
                <div className="message-bubble">
                  {msg.isStreaming && !msg.content
                    ? <span className="cursor" />
                    : msg.content}
                  {msg.isStreaming && msg.content && !toolStatus && <span className="cursor" />}
                </div>
              </div>
            ))}
            {toolStatus && (
              <div className="message assistant">
                <div className="tool-indicator">
                  <div className="mini-spinner" />
                  {toolStatus}
                </div>
              </div>
            )}
          </>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="chat-input-area">
        <div className="input-row">
          <textarea
            ref={textareaRef}
            className="chat-textarea"
            placeholder={briefLoading ? 'Analyzing your week…' : 'Ask about your calendar or create an event…'}
            value={input}
            onChange={e => { setInput(e.target.value); autoResize(); }}
            onKeyDown={handleKeyDown}
            rows={1}
            disabled={isBusy}
          />
          <button
            className="send-btn"
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || isBusy}
          >
            ↑
          </button>
        </div>
        <div className="input-hint">Enter to send · Shift+Enter for new line</div>
      </div>
    </div>
  );
}
