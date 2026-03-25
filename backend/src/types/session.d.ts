import 'express-session';
import type { SessionTokens, SessionUser } from '../lib/googleClient';

declare module 'express-session' {
  interface SessionData {
    tokens?: SessionTokens;
    user?: SessionUser;
  }
}
