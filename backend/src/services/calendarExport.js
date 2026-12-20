/**
 * calendarExport.js — Google Calendar & RFC 5545 iCalendar (.ics) Export
 *
 * Helper functions to export Mindcraft tutoring sessions to Google Calendar
 * and standard RFC 5545 .ics calendars.
 */

const crypto = require('node:crypto');
const { google } = require('googleapis');

const EPHEMERAL_ROOM_SECRET = crypto.randomBytes(32).toString('hex');

function getMeetRoomSecret() {
  const configured = process.env.MEET_ROOM_SECRET || process.env.CLERK_SECRET_KEY;
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MEET_ROOM_SECRET or CLERK_SECRET_KEY is required in production');
  }
  return EPHEMERAL_ROOM_SECRET;
}

function generateSessionRoomSecret(session = {}) {
  if (typeof session.meetRoomToken === 'string' && /^[a-f0-9]{24,64}$/i.test(session.meetRoomToken.trim())) {
    return session.meetRoomToken.trim();
  }
  const sessionId = String(session.sessionId || session.id || 'room');
  const teacherId = String(session.teacherId || session.teacherUid || '');
  const learnerId = String(session.learnerId || session.learnerUid || '');
  return crypto
    .createHmac('sha256', getMeetRoomSecret())
    .update(`mindcraft-jitsi-v1:${sessionId}:${teacherId}:${learnerId}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Creates an OAuth2 client with the application's credentials.
 * @returns {import('googleapis').Auth.OAuth2Client}
 */
function createOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI,
  );
}

/**
 * Generates the Google OAuth2 authorization URL.
 * @param {string} [state] — Optional state param for CSRF protection
 * @returns {string} Authorization URL
 */
function getAuthUrl(state = '') {
  const oAuth2Client = createOAuth2Client();
  return oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/calendar.events'],
    state,
    prompt: 'consent',
  });
}

/**
 * Exchanges an authorization code for OAuth tokens.
 * @param {string} code — Authorization code from Google callback
 * @returns {Promise<{ access_token: string, refresh_token?: string }>}
 */
async function exchangeCodeForTokens(code) {
  const oAuth2Client = createOAuth2Client();
  const { tokens } = await oAuth2Client.getToken(code);
  return tokens;
}

/**
 * Returns the unguessable HMAC-derived Jitsi Meet link for accepted online sessions, or '' otherwise.
 * @param {object} session
 * @returns {string}
 */
function getSessionMeetLink(session = {}) {
  const isInPerson = session.mode === 'In-Person' || session.mode === 'IN_PERSON';
  if (isInPerson) return '';
  if (session.status !== undefined && session.status !== null) {
    const normalizedStatus = String(session.status).toUpperCase();
    if (normalizedStatus !== 'UPCOMING' && normalizedStatus !== 'ACCEPTED') {
      return '';
    }
  }
  return `https://meet.jit.si/MindCraft-${generateSessionRoomSecret(session)}`;
}

function calendarTimes(session) {
  const start = new Date(session.scheduledAt ?? session.scheduledFor ?? Date.now());
  if (session.endTime != null) {
    const end = new Date(session.endTime);
    if (end > start) return { start, end };
  }

  const minutes = Number(session.duration);
  const duration = Number.isFinite(minutes) && minutes > 0 ? minutes : 60;
  return { start, end: new Date(start.getTime() + duration * 60000) };
}

function calendarTimeZone(value) {
  const timeZone = typeof value === 'string' ? value.trim() : '';
  if (!timeZone || /^[+-]/.test(timeZone)) return 'UTC';
  try {
    return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

/**
 * Generates a zero-failure Google Calendar Web Template URL (action=TEMPLATE)
 * with Jitsi link and optional peer email.
 *
 * @param {object} session
 * @param {string} [peerName]
 * @param {string|null} [peerEmail]
 * @returns {{ htmlLink: string, meetLink: string }}
 */
function generateCalendarDeepLink(session, peerName = 'Peer', peerEmail = null) {
  const sessionId = session.sessionId || session.id || 'room';
  const { start, end } = calendarTimes(session);
  const fmt = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');

  const isInPerson = session.mode === 'In-Person' || session.mode === 'IN_PERSON';
  const meetLink = isInPerson ? '' : (session.meetLink || getSessionMeetLink({ ...session, id: sessionId }));
  const skill = session.skill || session.title || 'Tutoring';
  const modeLabel = isInPerson ? 'In-Person' : 'Online';
  const location = isInPerson ? (session.location || 'In-Person') : meetLink;

  const detailLines = [
    `MindCraft P2P Tutoring Session with ${peerName}`,
    `Skill: ${skill}`,
    `Mode: ${modeLabel}`,
  ];
  if (meetLink) detailLines.push(`Join: ${meetLink}`);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `MindCraft Session: ${skill}`,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: detailLines.join('\n'),
    location,
  });
  if (peerEmail) params.append('add', peerEmail);

  return {
    htmlLink: `https://calendar.google.com/calendar/render?${params.toString()}`,
    meetLink,
  };
}

/**
 * Exports a tutoring session to the user's Google Calendar.
 * Wraps external calls in a 5-second timeout and gracefully falls back
 * to a zero-failure Google Calendar web link & Jitsi link on expired/unset credentials.
 *
 * @param {object} session   — Session object from Prisma
 * @param {object} tokens    — Google OAuth tokens
 * @param {string} peerName  — Name of the other user
 * @param {string} [peerEmail] — Email of the other user
 * @param {string} [timeZone] — IANA time zone for the event, defaulting to UTC
 * @returns {Promise<{ eventId: string|null, htmlLink: string, meetLink?: string }>}
 */
async function exportSessionToCalendar(session, tokens, peerName = 'Peer', peerEmail = null, timeZone = 'UTC') {
  const sessionId = session.sessionId || session.id || 'room';
  const { htmlLink: templateLink, meetLink: fallbackMeetLink } = generateCalendarDeepLink(session, peerName, peerEmail);

  if (!process.env.GOOGLE_CLIENT_ID || !tokens || !tokens.access_token) {
    console.warn('[CalendarExport] Google OAuth credentials or tokens missing/unset, falling back to static room link');
    return {
      eventId: null,
      htmlLink: templateLink,
      meetLink: fallbackMeetLink,
    };
  }

  try {
    const oAuth2Client = createOAuth2Client();
    oAuth2Client.setCredentials(tokens);

    const calendar = google.calendar({ version: 'v3', auth: oAuth2Client });

    const { start, end } = calendarTimes(session);
    const zone = calendarTimeZone(timeZone);

    const isOnline = session.mode === 'Online' || session.mode === 'ONLINE';
    const isInPerson = session.mode === 'In-Person' || session.mode === 'IN_PERSON';

    const event = {
      summary: `🎓 Mindcraft: ${session.skill || session.title || 'Tutoring'} with ${peerName}`,
      description: buildDescription(session, peerName),
      start: { dateTime: start.toISOString(), timeZone: zone },
      end: { dateTime: end.toISOString(), timeZone: zone },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 30 },
          { method: 'popup', minutes: 10 },
        ],
      },
      extendedProperties: {
        private: {
          mindcraft_session_id: sessionId,
          mindcraft_match_id: session.matchId || session.threadId || '',
        },
      },
      attendees: peerEmail ? [{ email: peerEmail }] : [],
    };

    if (isOnline) {
      if (session.meetLink) {
        event.location = session.meetLink;
        event.conferenceData = {
          entryPoints: [
            {
              entryPointType: 'video',
              uri: session.meetLink,
              label: 'Google Meet',
            },
          ],
          conferenceSolution: {
            name: 'Google Meet',
            key: { type: 'hangoutsMeet' },
          },
        };
      } else {
        event.conferenceData = {
          createRequest: {
            requestId: sessionId || Math.random().toString(36).substring(7),
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        };
      }
    } else if (isInPerson && session.location) {
      event.location = session.location;
    }

    const insertPromise = calendar.events.insert({
      calendarId: 'primary',
      resource: event,
      conferenceDataVersion: isOnline ? 1 : 0,
      sendUpdates: 'none',
    });

    const timeoutPromise = new Promise((_, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Google Calendar API call timed out after 5 seconds'));
      }, 5000);
      if (typeof timer.unref === 'function') timer.unref();
    });

    const response = await Promise.race([insertPromise, timeoutPromise]);

    let generatedMeetLink = null;
    if (isOnline && !session.meetLink && response?.data?.conferenceData) {
      const entryPoint = response.data.conferenceData.entryPoints?.find((ep) => ep.entryPointType === 'video');
      if (entryPoint && entryPoint.uri) {
        generatedMeetLink = entryPoint.uri;
      }
    }

    return {
      eventId: response?.data?.id || null,
      htmlLink: response?.data?.htmlLink || '',
      meetLink: generatedMeetLink || fallbackMeetLink,
    };
  } catch {
    console.warn('[CalendarExport] Google Calendar API error or timeout, falling back to static room link');
    return {
      eventId: null,
      htmlLink: templateLink,
      meetLink: fallbackMeetLink,
    };
  }
}

/**
 * Builds a rich description for the calendar event.
 */
function buildDescription(session, peerName) {
  const lines = [
    `📚 Skill: ${session.skill || session.title || 'Tutoring'}`,
    `👤 Peer: ${peerName}`,
    `📍 Mode: ${session.mode || 'Online'}`,
  ];

  if (session.meetLink) lines.push(`🔗 Meet: ${session.meetLink}`);
  if (session.location) lines.push(`📍 Location: ${session.location}`);
  if (session.notes) lines.push(`\n📝 Notes:\n${session.notes}`);

  lines.push('\n—\nScheduled via Mindcraft 🧠');
  return lines.join('\n');
}

function sanitizeIcsSingleLine(value, fallback = '') {
  const raw = value === undefined || value === null ? fallback : String(value);
  return raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .trim();
}

function sanitizeIcsDescription(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function sanitizeIcsUid(value, fallback) {
  const raw = String(value || fallback || '').replace(/[^a-zA-Z0-9._-]/g, '');
  return raw || fallback;
}

/**
 * Generates an RFC 5545 compliant .ics calendar string.
 * Strictly uses CRLF (\r\n) line terminators.
 *
 * @param {object} session
 * @param {string} [peerName]
 * @returns {string} RFC 5545 formatted .ics payload
 */
function generateIcsCalendar(session, peerName = 'Peer') {
  const pad = (n) => String(n).padStart(2, '0');
  const formatIcsDate = (date) => {
    const d = new Date(date);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  };

  const start = session.scheduledAt || session.scheduledFor || Date.now();
  const startDate = new Date(start);
  const durationMins = session.duration || 60;
  const endDate = session.endTime ? new Date(session.endTime) : new Date(startDate.getTime() + durationMins * 60 * 1000);
  const now = new Date();

  const uid = sanitizeIcsUid(session.sessionId || session.id, `session-${Date.now()}`);
  const safeSkill = sanitizeIcsSingleLine(session.skill || session.title, 'General');
  const safePeerName = sanitizeIcsSingleLine(peerName, 'Peer');
  const summary = `MindCraft Tutoring: ${safeSkill} with ${safePeerName}`;
  const isInPerson = session.mode === 'In-Person' || session.mode === 'IN_PERSON';
  const computedMeetLink = getSessionMeetLink(session);
  const rawMeetLink = isInPerson
    ? ''
    : (session.meetLink && /^https:\/\//i.test(String(session.meetLink).trim())
      ? String(session.meetLink).trim()
      : computedMeetLink);
  const meetLink = rawMeetLink ? sanitizeIcsSingleLine(rawMeetLink, computedMeetLink) : '';
  const location = isInPerson
    ? sanitizeIcsSingleLine(session.location, 'In-Person')
    : meetLink;
  const descriptionLines = [
    'MindCraft Tutoring Session',
    `Skill: ${String(session.skill || session.title || 'General').replace(/[\r\n]+/g, ' ')}`,
    `Peer: ${String(peerName || 'Peer').replace(/[\r\n]+/g, ' ')}`,
  ];
  if (rawMeetLink) {
    descriptionLines.push(`Join Link: ${rawMeetLink.replace(/[\r\n]+/g, ' ')}`);
  }
  const description = sanitizeIcsDescription(descriptionLines.join('\n'));

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MindCraft//Tutoring Session Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@mindcraft.app`,
    `DTSTAMP:${formatIcsDate(now)}`,
    `DTSTART:${formatIcsDate(startDate)}`,
    `DTEND:${formatIcsDate(endDate)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${location}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n') + '\r\n';
}

module.exports = {
  createOAuth2Client,
  getAuthUrl,
  exchangeCodeForTokens,
  generateSessionRoomSecret,
  getSessionMeetLink,
  generateCalendarDeepLink,
  exportSessionToCalendar,
  generateIcsCalendar,
};
