import { Router, Request, Response } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { google } from 'googleapis';
import { getRefreshedClient, SessionTokens } from '../lib/googleClient';
import { fetchEvents, computeStats, findFreeSlots } from '../lib/calendarUtils';

const router = Router();
const anthropic = new Anthropic();

const MAX_AGENT_ITERATIONS = 8;

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// ─── Create event ─────────────────────────────────────────────────────────────

async function createCalendarEvent(
  tokens: SessionTokens,
  onRefresh: (t: SessionTokens) => void,
  input: {
    title: string;
    start_datetime: string;
    end_datetime: string;
    description?: string;
    attendees?: string[];
    recurrence?: string;
  }
) {
  const auth = await getRefreshedClient(tokens, onRefresh);
  const calendar = google.calendar({ version: 'v3', auth });

  const event = await calendar.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: input.title,
      description: input.description,
      start: { dateTime: new Date(input.start_datetime).toISOString() },
      end:   { dateTime: new Date(input.end_datetime).toISOString() },
      attendees: input.attendees?.map((email) => ({ email })),
      recurrence: input.recurrence ? [input.recurrence] : undefined,
    },
  });

  return {
    id:    event.data.id,
    title: event.data.summary,
    start: event.data.start?.dateTime,
    end:   event.data.end?.dateTime,
    link:  event.data.htmlLink,
  };
}

// ─── Tool definitions ─────────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'get_calendar_events',
    description: 'Fetch calendar events for a date range. Returns titles, times, attendees, and locations.',
    input_schema: {
      type: 'object' as const,
      properties: {
        start_date: { type: 'string', description: 'Start date YYYY-MM-DD' },
        end_date:   { type: 'string', description: 'End date YYYY-MM-DD' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'analyze_meeting_patterns',
    description: 'Analyze meeting patterns for a date range: total hours, busiest times, most frequent meetings, averages.',
    input_schema: {
      type: 'object' as const,
      properties: {
        start_date: { type: 'string', description: 'Start date YYYY-MM-DD' },
        end_date:   { type: 'string', description: 'End date YYYY-MM-DD' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'find_free_slots',
    description: 'Find available time slots for scheduling. Returns gaps in the calendar during work hours.',
    input_schema: {
      type: 'object' as const,
      properties: {
        start_date:       { type: 'string', description: 'Start date YYYY-MM-DD' },
        end_date:         { type: 'string', description: 'End date YYYY-MM-DD' },
        duration_minutes: { type: 'number', description: 'Minimum slot length in minutes' },
        work_hours_start: { type: 'number', description: 'Work day start (0–23), default 9' },
        work_hours_end:   { type: 'number', description: 'Work day end (0–23), default 18' },
      },
      required: ['start_date', 'end_date', 'duration_minutes'],
    },
  },
  {
    name: 'create_calendar_event',
    description: `Create a new event on the user's Google Calendar. Use this when the user says things like "block", "schedule", "add", or "create" an event. For recurring events use a standard RRULE string. Always confirm the details back to the user after creating.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        title: {
          type: 'string',
          description: 'Event title',
        },
        start_datetime: {
          type: 'string',
          description: 'Start date and time in ISO 8601 format, e.g. 2024-03-25T09:00:00',
        },
        end_datetime: {
          type: 'string',
          description: 'End date and time in ISO 8601 format',
        },
        description: {
          type: 'string',
          description: 'Optional event description or notes',
        },
        attendees: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of attendee email addresses',
        },
        recurrence: {
          type: 'string',
          description: 'Optional RFC 5545 RRULE for recurring events. Examples: "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR" for Mon/Wed/Fri weekly, "RRULE:FREQ=DAILY;COUNT=5" for 5 days',
        },
      },
      required: ['title', 'start_datetime', 'end_datetime'],
    },
  },
  {
    name: 'send_email',
    description: `Send an email from the user's Gmail account. Use this when the user asks to send, email, or reach out to someone. Always show the drafted email to the user before sending unless they explicitly say to send immediately. After sending, confirm who it was sent to and the subject.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        to: {
          type: 'string',
          description: 'Recipient email address',
        },
        subject: {
          type: 'string',
          description: 'Email subject line',
        },
        body: {
          type: 'string',
          description: 'Email body as plain text',
        },
        cc: {
          type: 'string',
          description: 'Optional CC email address',
        },
      },
      required: ['to', 'subject', 'body'],
    },
  },
  {
    name: 'delete_calendar_event',
    description: `Delete an event from the user's Google Calendar. First use get_calendar_events to find the event ID. Confirm the deletion with the event title and time after completing.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        event_id: {
          type: 'string',
          description: 'The event ID to delete (from get_calendar_events)',
        },
        title: {
          type: 'string',
          description: 'Event title, used for the confirmation message',
        },
      },
      required: ['event_id'],
    },
  },
];

// ─── Tool runner ──────────────────────────────────────────────────────────────

async function runTool(
  name: string,
  input: Record<string, unknown>,
  tokens: SessionTokens,
  onRefresh: (t: SessionTokens) => void
): Promise<string> {
  switch (name) {
    case 'get_calendar_events': {
      const events = await fetchEvents(tokens, input.start_date as string, input.end_date as string, onRefresh);
      return JSON.stringify(
        events.map((e) => ({
          title:     e.summary ?? 'Untitled',
          start:     e.start?.dateTime ?? e.start?.date,
          end:       e.end?.dateTime   ?? e.end?.date,
          isAllDay:  !e.start?.dateTime,
          attendees: (e.attendees ?? []).map((a) => a.email ?? '').filter(Boolean),
          location:  e.location ?? null,
        })),
        null, 2
      );
    }

    case 'analyze_meeting_patterns': {
      const events = await fetchEvents(tokens, input.start_date as string, input.end_date as string, onRefresh);
      return JSON.stringify(computeStats(events, input.start_date as string, input.end_date as string), null, 2);
    }

    case 'find_free_slots': {
      const events = await fetchEvents(tokens, input.start_date as string, input.end_date as string, onRefresh);
      return JSON.stringify(
        findFreeSlots(
          events,
          input.start_date as string,
          input.end_date as string,
          input.duration_minutes as number,
          input.work_hours_start as number | undefined,
          input.work_hours_end   as number | undefined
        ),
        null, 2
      );
    }

    case 'create_calendar_event': {
      const result = await createCalendarEvent(tokens, onRefresh, {
        title:          input.title as string,
        start_datetime: input.start_datetime as string,
        end_datetime:   input.end_datetime as string,
        description:    input.description as string | undefined,
        attendees:      input.attendees as string[] | undefined,
        recurrence:     input.recurrence as string | undefined,
      });
      return JSON.stringify({ success: true, event: result }, null, 2);
    }

    case 'send_email': {
      const auth = await getRefreshedClient(tokens, onRefresh);
      const gmail = google.gmail({ version: 'v1', auth });

      const lines = [
        `To: ${input.to as string}`,
        ...(input.cc ? [`Cc: ${input.cc as string}`] : []),
        `Subject: ${input.subject as string}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        input.body as string,
      ];
      const raw = Buffer.from(lines.join('\r\n')).toString('base64url');

      await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
      return JSON.stringify({ success: true, to: input.to, subject: input.subject }, null, 2);
    }

    case 'delete_calendar_event': {
      const auth = await getRefreshedClient(tokens, onRefresh);
      const calendar = google.calendar({ version: 'v3', auth });
      await calendar.events.delete({ calendarId: 'primary', eventId: input.event_id as string });
      return JSON.stringify({ success: true, deleted: input.title ?? input.event_id }, null, 2);
    }

    default:
      return JSON.stringify({ error: `Unknown tool: ${name}` });
  }
}

// ─── Route ────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = (today: string) => `\
You are a helpful calendar assistant with access to the user's Google Calendar.
Today is ${today}.

You can:
- Fetch and analyze calendar events using tools
- Identify meeting patterns and time inefficiencies
- Find free time slots for scheduling
- Draft professional scheduling emails with specific proposed times
- Create, block, schedule, and delete events directly on the calendar
- Set up recurring events (daily standups, weekly blocks, etc.)
- Send emails via Gmail (scheduling requests, follow-ups, etc.)

Always use tools to fetch real calendar data before making recommendations.
When drafting scheduling emails, call find_free_slots first to suggest concrete times.
When the user asks to create or block time, use create_calendar_event immediately — don't ask for confirmation first unless critical details are missing.
After creating an event, confirm what was created with the title, day, and time.
For emails: draft the email text in your response first, then use send_email to send it. After sending, confirm who it went to and the subject.`;

router.post('/message', async (req: Request, res: Response) => {
  if (!req.session.tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { messages } = req.body as { messages?: unknown };
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' });
  }

  const validMessages = (messages as unknown[]).filter(
    (m): m is ChatMessage =>
      typeof m === 'object' &&
      m !== null &&
      typeof (m as ChatMessage).content === 'string' &&
      ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant')
  );

  if (validMessages.length === 0) {
    return res.status(400).json({ error: 'No valid messages provided' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (data: object) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  try {
    let currentMessages: Anthropic.MessageParam[] = validMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    let iterations = 0;

    while (iterations < MAX_AGENT_ITERATIONS) {
      iterations++;

      const response = await anthropic.messages.create({
        model: 'claude-opus-4-6',
        max_tokens: 4096,
        system: SYSTEM_PROMPT(today),
        tools: TOOLS,
        messages: currentMessages,
      });

      for (const block of response.content) {
        if (block.type === 'text' && block.text) {
          send({ type: 'text', text: block.text });
        }
      }

      if (response.stop_reason === 'end_turn') {
        send({ type: 'done' });
        break;
      }

      if (response.stop_reason === 'tool_use') {
        const toolBlocks = response.content.filter(
          (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
        );

        send({ type: 'tool_start', tools: toolBlocks.map((t) => t.name) });
        currentMessages.push({ role: 'assistant', content: response.content });

        const toolResults: Anthropic.ToolResultBlockParam[] = await Promise.all(
          toolBlocks.map(async (tb) => {
            try {
              const result = await runTool(
                tb.name,
                tb.input as Record<string, unknown>,
                req.session.tokens!,
                (updated) => { req.session.tokens = updated; }
              );
              return { type: 'tool_result' as const, tool_use_id: tb.id, content: result };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Unknown error';
              // Surface a useful hint for the common auth scope error
              const friendly = msg.includes('insufficientPermissions') || msg.includes('403')
                ? 'Insufficient permissions. Please sign out and sign back in to grant the required access.'
                : `Error: ${msg}`;
              return { type: 'tool_result' as const, tool_use_id: tb.id, content: friendly, is_error: true };
            }
          })
        );

        // Notify frontend of calendar mutations so it can refresh
        const createdEvent = toolResults.find((_, i) => toolBlocks[i].name === 'create_calendar_event' && !toolResults[i].is_error);
        if (createdEvent) send({ type: 'event_created' });
        const deletedEvent = toolResults.find((_, i) => toolBlocks[i].name === 'delete_calendar_event' && !toolResults[i].is_error);
        if (deletedEvent) send({ type: 'event_deleted' });

        send({ type: 'tool_end' });
        currentMessages.push({ role: 'user', content: toolResults });
        continue;
      }

      send({ type: 'done' });
      break;
    }

    if (iterations >= MAX_AGENT_ITERATIONS) {
      send({ type: 'text', text: '\n\n*(Reached maximum reasoning steps — please try a more specific question.)*' });
      send({ type: 'done' });
    }
  } catch (err) {
    console.error('Chat error:', err);
    const msg = err instanceof Error ? err.message : 'Unexpected error';
    send({ type: 'error', message: msg });
  } finally {
    res.end();
  }
});

export default router;
