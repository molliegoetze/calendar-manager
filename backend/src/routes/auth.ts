import { Router, Request, Response } from 'express';
import { google } from 'googleapis';
import { createOAuth2Client } from '../lib/googleClient';

const router = Router();

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

router.get('/google', (_req: Request, res: Response) => {
  const client = createOAuth2Client();
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent',
  });
  res.redirect(authUrl);
});

router.get('/callback', async (req: Request, res: Response) => {
  const { code, error } = req.query;

  if (error || !code) {
    return res.redirect(`${FRONTEND_URL}?error=auth_denied`);
  }

  try {
    const client = createOAuth2Client();
    const { tokens } = await client.getToken(code as string);
    client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const { data: userInfo } = await oauth2.userinfo.get();

    req.session.tokens = tokens;
    req.session.user = {
      email: userInfo.email ?? '',
      name: userInfo.name ?? '',
      picture: userInfo.picture ?? undefined,
    };

    res.redirect(FRONTEND_URL);
  } catch (err) {
    console.error('Auth callback error:', err);
    res.redirect(`${FRONTEND_URL}?error=auth_failed`);
  }
});

router.get('/status', (req: Request, res: Response) => {
  if (req.session.user && req.session.tokens) {
    res.json({ authenticated: true, user: req.session.user });
  } else {
    res.json({ authenticated: false });
  }
});

router.post('/logout', (req: Request, res: Response) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

export default router;
