import { Router, Request, Response } from 'express';
import { google, calendar_v3 } from 'googleapis';
import { getRefreshedClient } from '../lib/googleClient';

const router = Router();

router.get('/events', async (req: Request, res: Response) => {
  if (!req.session.tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { start, end } = req.query;
  if (!start || !end) {
    return res.status(400).json({ error: 'start and end query params required' });
  }

  const startDate = new Date(start as string);
  const endDate = new Date(end as string);
  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return res.status(400).json({ error: 'Invalid date format' });
  }

  try {
    const auth = await getRefreshedClient(req.session.tokens, (updated) => {
      req.session.tokens = updated;
    });
    const calendar = google.calendar({ version: 'v3', auth });

    const response = await calendar.events.list({
      calendarId: 'primary',
      timeMin: startDate.toISOString(),
      timeMax: endDate.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250,
    });

    const events = (response.data.items ?? []).map((e: calendar_v3.Schema$Event) => ({
      id: e.id,
      title: e.summary ?? 'Untitled',
      start: e.start?.dateTime ?? e.start?.date,
      end: e.end?.dateTime ?? e.end?.date,
      isAllDay: !e.start?.dateTime,
      attendees: (e.attendees ?? []).map((a) => a.email ?? '').filter(Boolean),
      location: e.location ?? null,
      description: e.description ?? null,
    }));

    res.json(events);
  } catch (err) {
    console.error('Calendar error:', err);
    res.status(500).json({ error: 'Failed to fetch calendar events' });
  }
});

router.delete('/events/:id', async (req: Request, res: Response) => {
  if (!req.session.tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const auth = await getRefreshedClient(req.session.tokens, (updated) => {
      req.session.tokens = updated;
    });
    const calendar = google.calendar({ version: 'v3', auth });
    await calendar.events.delete({ calendarId: 'primary', eventId: req.params.id });
    res.json({ success: true });
  } catch (err) {
    console.error('Delete event error:', err);
    res.status(500).json({ error: 'Failed to delete event' });
  }
});

export default router;
