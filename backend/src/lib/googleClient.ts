import { google } from 'googleapis';
import type { Credentials } from 'google-auth-library';

export interface SessionTokens extends Credentials {}

export interface SessionUser {
  email: string;
  name: string;
  picture?: string;
}

export function createOAuth2Client(tokens?: SessionTokens) {
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
  if (tokens) client.setCredentials(tokens);
  return client;
}

/**
 * Returns a refreshed OAuth2 client. If the access token is expired or about
 * to expire (within 5 min), googleapis will automatically use the refresh
 * token. We capture the new tokens and persist them back to the session so
 * subsequent requests don't re-trigger a refresh.
 */
export async function getRefreshedClient(
  tokens: SessionTokens,
  onRefresh: (updated: SessionTokens) => void
) {
  const client = createOAuth2Client(tokens);

  client.on('tokens', (refreshed) => {
    // Merge: keep the refresh_token if the new response omits it
    const merged: SessionTokens = { ...tokens, ...refreshed };
    onRefresh(merged);
  });

  return client;
}
