const statusOf = (session) => String(session?.status || '').toUpperCase();

export function getChatSessionBanners(sessions) {
  const list = Array.isArray(sessions) ? sessions : [];
  return {
    upcomingSessions: list.filter((session) => {
      const status = statusOf(session);
      return status === 'UPCOMING' || status === 'ACCEPTED';
    }),
    pendingSessions: list.filter((session) => statusOf(session) === 'PENDING'),
    completedUnrated: list.filter(
      (session) => statusOf(session) === 'COMPLETED' && (!session.rating || session.rating === 0),
    ),
  };
}
