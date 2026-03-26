import { useState, useRef, useEffect } from 'react';
import { CalendarEvent } from '../types';

interface Props {
  events: CalendarEvent[];
  weekStart: Date;
  onWeekChange: (d: Date) => void;
  onEventDelete: (id: string) => void;
}

const EVENT_COLORS = [
  { bg: '#e0e7ff', text: '#3730a3', border: '#a5b4fc' },
  { bg: '#d1fae5', text: '#065f46', border: '#6ee7b7' },
  { bg: '#fee2e2', text: '#991b1b', border: '#fca5a5' },
  { bg: '#fef3c7', text: '#92400e', border: '#fcd34d' },
  { bg: '#e0f2fe', text: '#0c4a6e', border: '#7dd3fc' },
  { bg: '#f3e8ff', text: '#581c87', border: '#d8b4fe' },
  { bg: '#fce7f3', text: '#831843', border: '#f9a8d4' },
];

function getEventColor(title: string) {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) & 0xffffffff;
  return EVENT_COLORS[Math.abs(hash) % EVENT_COLORS.length];
}

function getWeekDays(start: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 7am to 8pm

function formatWeekLabel(start: Date): string {
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (start.getMonth() === end.getMonth()) {
    return `${start.toLocaleDateString('en-US', opts)} – ${end.getDate()}, ${start.getFullYear()}`;
  }
  return `${start.toLocaleDateString('en-US', opts)} – ${end.toLocaleDateString('en-US', opts)}, ${start.getFullYear()}`;
}

function parseEventTime(dt: string) {
  const d = new Date(dt);
  return { h: d.getHours(), m: d.getMinutes(), date: d };
}

function formatTimeRange(e: CalendarEvent) {
  const s = parseEventTime(e.start);
  const en = parseEventTime(e.end);
  const fmt = (h: number, m: number) => {
    const ampm = h >= 12 ? 'pm' : 'am';
    const hr = h % 12 || 12;
    return m === 0 ? `${hr}${ampm}` : `${hr}:${m.toString().padStart(2, '0')}${ampm}`;
  };
  return `${fmt(s.h, s.m)} – ${fmt(en.h, en.m)}`;
}

interface PopupState {
  event: CalendarEvent;
  x: number;
  y: number;
}

export default function CalendarView({ events, weekStart, onWeekChange, onEventDelete }: Props) {
  const days = getWeekDays(weekStart);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [popup, setPopup] = useState<PopupState | null>(null);
  const [deleting, setDeleting] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popup) return;
    function handleClick(e: MouseEvent) {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        setPopup(null);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [popup]);

  function openPopup(e: React.MouseEvent, event: CalendarEvent) {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = Math.min(rect.right + 8, window.innerWidth - 260);
    const y = Math.min(rect.top, window.innerHeight - 200);
    setPopup({ event, x, y });
    setDeleting(false);
  }

  async function handleDelete() {
    if (!popup) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/calendar/events/${popup.event.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Delete failed');
      onEventDelete(popup.event.id);
      setPopup(null);
    } catch {
      setDeleting(false);
    }
  }

  function goWeek(delta: number) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + delta * 7);
    onWeekChange(d);
  }

  function goToday() {
    const d = new Date();
    const dow = d.getDay();
    const diff = d.getDate() - dow + (dow === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    onWeekChange(d);
  }

  const timedEvents = events.filter(e => !e.isAllDay && e.start && e.start.includes('T'));
  const allDayEvents = events.filter(e => e.isAllDay);

  function getEventsForDay(day: Date, timed: boolean) {
    const ds = day.toDateString();
    return (timed ? timedEvents : allDayEvents).filter(e => {
      const s = timed ? e.start : (e.start || '').split('T')[0];
      if (!s) return false;
      return timed ? new Date(s).toDateString() === ds : new Date(s + 'T00:00:00').toDateString() === ds;
    });
  }

  function eventTop(e: CalendarEvent) {
    const { h, m } = parseEventTime(e.start);
    return ((h - 7) * 60 + m);
  }

  function eventHeight(e: CalendarEvent) {
    const s = parseEventTime(e.start);
    const en = parseEventTime(e.end);
    const mins = (en.date.getTime() - s.date.getTime()) / 60000;
    return Math.max(mins, 20);
  }

  function formatHour(h: number) {
    const ampm = h >= 12 ? 'pm' : 'am';
    return `${h % 12 || 12}${ampm}`;
  }

  return (
    <div className="calendar-view">
      <div className="calendar-nav">
        <button className="nav-btn" onClick={() => goWeek(-1)}>‹</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="week-label">{formatWeekLabel(weekStart)}</span>
          <button className="today-btn" onClick={goToday}>Today</button>
        </div>
        <button className="nav-btn" onClick={() => goWeek(1)}>›</button>
      </div>

      <div className="calendar-grid">
        <div className="all-day-row">
          <div className="all-day-label">All day</div>
          {days.map((day, i) => (
            <div key={i} className="all-day-col">
              {getEventsForDay(day, false).map(e => {
                const c = getEventColor(e.title);
                return (
                  <div
                    key={e.id}
                    className="all-day-event"
                    style={{ background: c.bg, color: c.text, cursor: 'pointer' }}
                    onClick={(ev) => openPopup(ev, e)}
                  >
                    {e.title}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="day-headers">
          <div style={{ borderLeft: 'none' }} />
          {days.map((day, i) => {
            const isToday = day.toDateString() === today.toDateString();
            return (
              <div key={i} className="day-header">
                <div className="day-name">{DAY_NAMES[i]}</div>
                <div className={`day-num ${isToday ? 'today' : ''}`}>{day.getDate()}</div>
              </div>
            );
          })}
        </div>

        <div className="time-grid">
          <div className="time-col">
            {HOURS.map(h => (
              <div key={h} className="time-label">{formatHour(h)}</div>
            ))}
          </div>
          {days.map((day, di) => {
            const isToday = day.toDateString() === today.toDateString();
            const dayEvts = getEventsForDay(day, true);
            return (
              <div key={di} className={`day-col ${isToday ? 'today-col' : ''}`}>
                {HOURS.map(h => (
                  <div key={h} className="hour-cell">
                    <div className="half-line" />
                  </div>
                ))}
                {dayEvts.map(e => {
                  const c = getEventColor(e.title);
                  const top = eventTop(e);
                  const height = eventHeight(e);
                  if (top < 0 || top > 14 * 60) return null;
                  return (
                    <div
                      key={e.id}
                      className="event-block"
                      style={{
                        top: `${top}px`,
                        height: `${height}px`,
                        background: c.bg,
                        color: c.text,
                        borderLeft: `3px solid ${c.border}`,
                      }}
                      onClick={(ev) => openPopup(ev, e)}
                    >
                      <div className="event-title">{e.title}</div>
                      {height >= 30 && <div className="event-time">{formatTimeRange(e)}</div>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {popup && (
        <div
          ref={popupRef}
          className="event-popup"
          style={{ top: popup.y, left: popup.x }}
        >
          <div className="event-popup-title">{popup.event.title}</div>
          {!popup.event.isAllDay && (
            <div className="event-popup-time">{formatTimeRange(popup.event)}</div>
          )}
          {popup.event.location && (
            <div className="event-popup-meta">{popup.event.location}</div>
          )}
          {popup.event.attendees?.length > 0 && (
            <div className="event-popup-meta">{popup.event.attendees.join(', ')}</div>
          )}
          <button
            className="event-popup-delete"
            onClick={handleDelete}
            disabled={deleting}
          >
            {deleting ? 'Deleting…' : 'Delete event'}
          </button>
        </div>
      )}
    </div>
  );
}
