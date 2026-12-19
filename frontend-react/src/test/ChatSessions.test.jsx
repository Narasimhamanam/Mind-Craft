import { describe, expect, it } from 'vitest';
import { getChatSessionBanners } from '../utils/chatSessions';

describe('getChatSessionBanners', () => {
  it('classifies the uppercase statuses returned by the session API', () => {
    const { upcomingSessions, pendingSessions, completedUnrated } = getChatSessionBanners([
      { sessionId: 's1', status: 'PENDING', skill: 'Algebra' },
      { sessionId: 's2', status: 'UPCOMING', skill: 'Calculus' },
      { sessionId: 's3', status: 'COMPLETED', skill: 'Geometry', rating: 0 },
    ]);

    expect(upcomingSessions.map((s) => s.sessionId)).toEqual(['s2']);
    expect(pendingSessions.map((s) => s.sessionId)).toEqual(['s1']);
    expect(completedUnrated.map((s) => s.sessionId)).toEqual(['s3']);
  });

  it('keeps legacy lowercase statuses and treats ACCEPTED as upcoming', () => {
    const { upcomingSessions, pendingSessions, completedUnrated } = getChatSessionBanners([
      { sessionId: 's1', status: 'upcoming' },
      { sessionId: 's2', status: 'accepted' },
      { sessionId: 's3', status: 'pending' },
      { sessionId: 's4', status: 'completed', rating: null },
    ]);

    expect(upcomingSessions.map((s) => s.sessionId)).toEqual(['s1', 's2']);
    expect(pendingSessions.map((s) => s.sessionId)).toEqual(['s3']);
    expect(completedUnrated.map((s) => s.sessionId)).toEqual(['s4']);
  });

  it('excludes rated, cancelled and statusless sessions', () => {
    const { upcomingSessions, pendingSessions, completedUnrated } = getChatSessionBanners([
      { sessionId: 's1', status: 'COMPLETED', rating: 5 },
      { sessionId: 's2', status: 'CANCELLED' },
      { sessionId: 's3', status: 'REJECTED' },
      { sessionId: 's4' },
    ]);

    expect(upcomingSessions).toEqual([]);
    expect(pendingSessions).toEqual([]);
    expect(completedUnrated).toEqual([]);
  });
});
