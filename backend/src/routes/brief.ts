import { Router, Request, Response } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { fetchEvents, computeStats, getCurrentWeekBounds } from '../lib/calendarUtils';

const router = Router();
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * GET /api/chat/brief
 * Returns a Claude-generated 3-bullet narrative of the current week.
 * Called once on login to pre-populate the chat with a proactive insight.
 */
router.get('/', async (req: Request, res: Response) => {
  if (!req.session.tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { start, end } = getCurrentWeekBounds();
    const startStr = start.toISOString().split('T')[0];
    const endStr   = end.toISOString().split('T')[0];

    const events = await fetchEvents(
      req.session.tokens,
      startStr,
      endStr,
      (updated) => { req.session.tokens = updated; }
    );

    const stats = computeStats(events, startStr, endStr);
    const today = new Date().toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric',
    });

    const response = await anthropic.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 400,
      messages: [
        {
          role: 'user',
          content: `Today is ${today}. Here are the stats for my calendar this week:

${JSON.stringify(stats, null, 2)}

Write exactly 3 bullet points (using •) giving me a sharp, specific weekly brief. Cover:
1. Overall meeting load with a concrete number and brief verdict (is this heavy, light, typical?)
2. When my calendar is most fragmented or busiest — be specific about days/times
3. One concrete, actionable recommendation I can act on today

Use real numbers from the data. Be direct. No preamble, no sign-off.`,
        },
      ],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    res.json({ text, stats });
  } catch (err) {
    console.error('Brief error:', err);
    res.status(500).json({ error: 'Failed to generate brief' });
  }
});

export default router;
