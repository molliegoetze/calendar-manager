import { useState, useEffect, useCallback } from 'react';
import LoginPage from './components/LoginPage';
import CalendarView from './components/CalendarView';
import ChatInterface from './components/ChatInterface';
import { User, Message, CalendarEvent } from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [briefLoading, setBriefLoading] = useState(false);
  const [weekStart, setWeekStart] = useState(() => {
    const d = new Date();
    const day = d.getDay();
    d.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const fetchEvents = useCallback(async (start: Date) => {
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    try {
      const res = await fetch(
        `/api/calendar/events?start=${start.toISOString()}&end=${end.toISOString()}`,
        { credentials: 'include' }
      );
      const data = await res.json();
      setEvents(data);
    } catch (e) {
      console.error('Failed to fetch events:', e);
    }
  }, []);

  async function fetchBrief() {
    setBriefLoading(true);
    // Show a placeholder while the brief loads
    const placeholderId = crypto.randomUUID();
    setMessages([{
      id: placeholderId,
      role: 'assistant',
      content: '',
      isStreaming: true,
      timestamp: new Date(),
    }]);

    try {
      const res = await fetch('/api/brief', { credentials: 'include' });
      if (!res.ok) throw new Error('Brief fetch failed');
      const { text } = await res.json() as { text: string };
      setMessages([{
        id: placeholderId,
        role: 'assistant',
        content: text,
        isStreaming: false,
        timestamp: new Date(),
      }]);
    } catch {
      // Brief failed silently — just clear the placeholder
      setMessages([]);
    } finally {
      setBriefLoading(false);
    }
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      const data = await res.json() as { authenticated: boolean; user?: User };
      if (data.authenticated && data.user) {
        setUser(data.user);
      }
    } catch (e) {
      console.error('Auth check failed:', e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { checkAuth(); }, []);

  useEffect(() => {
    if (user) {
      fetchEvents(weekStart);
      fetchBrief();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (user) fetchEvents(weekStart);
  }, [weekStart, fetchEvents, user]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setUser(null);
    setEvents([]);
    setMessages([]);
  }

  function handleEventCreated() {
    fetchEvents(weekStart);
  }

  function handleEventDeleted() {
    fetchEvents(weekStart);
  }

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
      </div>
    );
  }

  if (!user) return <LoginPage />;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-left">
          <span className="logo">📅</span>
          <h1>Calendar Assistant</h1>
        </div>
        <div className="header-right">
          {user.picture && <img src={user.picture} alt={user.name} className="avatar" />}
          <span className="user-name">{user.name}</span>
          <button className="logout-btn" onClick={handleLogout}>Sign out</button>
        </div>
      </header>
      <main className="app-main">
        <div className="calendar-panel">
          <CalendarView
            events={events}
            weekStart={weekStart}
            onWeekChange={setWeekStart}
            onEventDelete={handleEventDeleted}
          />
        </div>
        <div className="chat-panel">
          <ChatInterface
            messages={messages}
            setMessages={setMessages}
            briefLoading={briefLoading}
            onEventCreated={handleEventCreated}
          />
        </div>
      </main>
    </div>
  );
}
