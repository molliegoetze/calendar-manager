import dotenv from 'dotenv';
dotenv.config(); // Must be first — routes read process.env at module load time

import express from 'express';
import session from 'express-session';
import cors from 'cors';
import authRoutes from './routes/auth';
import calendarRoutes from './routes/calendar';
import chatRoutes from './routes/chat';
import briefRoutes from './routes/brief';

const app = express();
const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-this',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: 'lax',
  },
}));

app.use('/api/auth',     authRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/chat',     chatRoutes);
app.use('/api/brief',    briefRoutes);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT} (frontend: ${FRONTEND_URL})`);
});
