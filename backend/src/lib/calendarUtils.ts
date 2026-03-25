import { google, calendar_v3 } from 'googleapis';
import { SessionTokens } from './googleClient';
import { getRefreshedClient } from './googleClient';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FreeSlot {
  start: string;
  end: string;
  durationMinutes: number;
}

export interface MeetingStats {
  totalEvents: number;
  totalMeetingHours: number;
  averageMeetingHoursPerDay: number;
  meetingsByDay: Record<string, number>;
  busiestHour: string;
  longestMeeting: { title: string; durationMinutes: number };
  mostFrequent: [string, number][];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function getCurrentWeekBounds(): { start: Date; end: Date } {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday
  const start = new Date(now);
  start.setDate(diff);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return { start, end };
}

// ─── Fetch ────────────────────────────────────────────────────────────────────

export async function fetchEvents(
  tokens: SessionTokens,
  startDate: string,
  endDate: string,
  onRefresh: (t: SessionTokens) => void
): Promise<calendar_v3.Schema$Event[]> {
  const auth = await getRefreshedClient(tokens, onRefresh);
  const calendar = google.calendar({ version: 'v3', auth });
  const res = await calendar.events.list({
    calendarId: 'primary',
    timeMin: new Date(startDate).toISOString(),
    timeMax: new Date(endDate).toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 500,
  });
  return res.data.items ?? [];
}

// ─── Stats ────────────────────────────────────────────────────────────────────

export function computeStats(
  events: calendar_v3.Schema$Event[],
  startDate: string,
  endDate: string
): MeetingStats {
  let totalMins = 0;
  const byDay: Record<string, number> = {};
  const byHour: Record<number, number> = {};
  const titleCounts: Record<string, number> = {};
  let longestTitle = '';
  let longestDuration = 0;

  // Count actual weekdays in range for correct average
  let weekdays = 0;
  for (let d = new Date(startDate); d < new Date(endDate); d.setDate(d.getDate() + 1)) {
    if (d.getDay() !== 0 && d.getDay() !== 6) weekdays++;
  }

  for (const e of events) {
    if (!e.start?.dateTime) continue;
    const s  = new Date(e.start.dateTime);
    const en = new Date(e.end?.dateTime ?? e.start.dateTime);
    const mins = (en.getTime() - s.getTime()) / 60000;
    totalMins += mins;

    const day = s.toLocaleDateString('en-US', { weekday: 'long' });
    byDay[day] = (byDay[day] ?? 0) + 1;
    byHour[s.getHours()] = (byHour[s.getHours()] ?? 0) + 1;

    const title = e.summary ?? 'Untitled';
    titleCounts[title] = (titleCounts[title] ?? 0) + 1;
    if (mins > longestDuration) { longestDuration = mins; longestTitle = title; }
  }

  const busiestEntry = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0];

  return {
    totalEvents: events.filter((e) => e.start?.dateTime).length,
    totalMeetingHours: Math.round((totalMins / 60) * 10) / 10,
    averageMeetingHoursPerDay: weekdays > 0 ? Math.round((totalMins / 60 / weekdays) * 10) / 10 : 0,
    meetingsByDay: byDay,
    busiestHour: busiestEntry ? `${busiestEntry[0]}:00 (${busiestEntry[1]} meetings)` : 'N/A',
    longestMeeting: { title: longestTitle, durationMinutes: Math.round(longestDuration) },
    mostFrequent: Object.entries(titleCounts).sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
}

// ─── Free slots ───────────────────────────────────────────────────────────────

export function findFreeSlots(
  events: calendar_v3.Schema$Event[],
  startDate: string,
  endDate: string,
  durationMins: number,
  workStart = 9,
  workEnd = 18
): FreeSlot[] {
  const durationMs = durationMins * 60000;
  const slots: FreeSlot[] = [];

  for (
    let d = new Date(startDate);
    d <= new Date(endDate);
    d.setDate(d.getDate() + 1)
  ) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;

    const dayStr = d.toDateString();
    const busyIntervals = events
      .filter((e) => e.start?.dateTime && new Date(e.start.dateTime).toDateString() === dayStr)
      .map((e) => ({
        start: new Date(e.start!.dateTime!).getTime(),
        end:   new Date(e.end!.dateTime!).getTime(),
      }))
      .sort((a, b) => a.start - b.start);

    const dayStart = new Date(d);
    dayStart.setHours(workStart, 0, 0, 0);
    const dayEnd = new Date(d);
    dayEnd.setHours(workEnd, 0, 0, 0);

    let cur = dayStart.getTime();
    for (const interval of busyIntervals) {
      if (interval.start > cur && interval.start - cur >= durationMs) {
        slots.push({
          start: new Date(cur).toISOString(),
          end: new Date(interval.start).toISOString(),
          durationMinutes: Math.round((interval.start - cur) / 60000),
        });
      }
      cur = Math.max(cur, interval.end);
    }
    if (dayEnd.getTime() - cur >= durationMs) {
      slots.push({
        start: new Date(cur).toISOString(),
        end: dayEnd.toISOString(),
        durationMinutes: Math.round((dayEnd.getTime() - cur) / 60000),
      });
    }
  }

  return slots.slice(0, 20);
}
