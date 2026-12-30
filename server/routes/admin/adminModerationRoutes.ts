import type { Express, Request, Response } from 'express';
import { SERIES_EPISODES } from '../../catalog.ts';
import {
  getAccountCatalog,
  getAccountUpcoming,
  requireAdmin,
  requireCsrf,
  summarizeRatingsForMedia,
} from '../../context.ts';
import { sanitizeDisplayText } from '../../security.ts';
import {
  appendAuditLog,
  appendMediaActivity,
  loadStore,
  saveStore,
  type IssueStatus,
  type MediaActivityAction,
} from '../../store.ts';
import {
  ALLOWED_ACTIVITY_ACTIONS,
  ALLOWED_ISSUE_STATUSES,
  serializeAdminComment,
  summarizeActivityCounts,
  summarizeIssueCounts,
} from './adminHelpers.ts';

export function registerAdminModerationRoutes(app: Express): void {
  app.get('/api/admin/activity', requireAdmin, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const rawAction = typeof req.query.action === 'string' ? req.query.action.trim() : 'all';
    const actionFilter: 'all' | MediaActivityAction = ALLOWED_ACTIVITY_ACTIONS.includes(rawAction as MediaActivityAction)
      ? (rawAction as MediaActivityAction)
      : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const accountEntries = store.libraryActivity
      .filter((entry) => entry.accountId === accountId)
      .sort((a, b) => b.timestamp - a.timestamp);
    const counts = summarizeActivityCounts(accountEntries);

    const filtered = accountEntries.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (search) {
        const diffText = entry.changedFields
          .map((d) => `${d.label} ${d.previousValue} ${d.nextValue}`)
          .join(' ');
        const haystack = `${entry.mediaTitle} ${entry.summary} ${entry.adminProfileName} ${entry.adminAccountId} ${entry.action} ${diffText}`.toLowerCase();
        return haystack.includes(search);
      }
      return true;
    });

    res.json({ entries: filtered, counts });
  });

  app.get('/api/admin/issues', requireAdmin, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const allAccountIssues = store.userIssues.filter((i) => i.accountId === accountId);
    const counts = summarizeIssueCounts(allAccountIssues);

    const statusPriority: Record<IssueStatus, number> = { open: 0, in_progress: 1, resolved: 2 };
    const filtered = allAccountIssues
      .filter((issue) => {
        if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
        if (search) {
          const hay = `${issue.subject} ${issue.message} ${issue.profileName} ${issue.mediaTitle ?? ''} ${issue.adminReply}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      })
      .sort((a, b) => statusPriority[a.status] - statusPriority[b.status] || b.updatedAt - a.updatedAt);

    res.json({ issues: filtered, counts });
  });

  app.patch('/api/admin/issues/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const issue = store.userIssues.find((i) => i.id === req.params.id && i.accountId === account.id);
    if (!issue) {
      res.status(404).json({ error: 'Issue report not found.' });
      return;
    }

    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : issue.status;
    if (!ALLOWED_ISSUE_STATUSES.includes(rawStatus as IssueStatus)) {
      res.status(400).json({ error: 'Invalid issue status.' });
      return;
    }

    const nextStatus = rawStatus as IssueStatus;
    const nextReply =
      req.body?.adminReply !== undefined ? sanitizeDisplayText(req.body.adminReply, 1500) : issue.adminReply;

    const now = Date.now();
    issue.status = nextStatus;
    issue.adminReply = nextReply;
    issue.updatedAt = now;
    if (nextStatus === 'resolved') {
      issue.resolvedAt = now;
      issue.resolvedByProfileName = activeProfile!.name;
    } else {
      issue.resolvedAt = null;
      issue.resolvedByProfileName = nextReply ? activeProfile!.name : null;
    }

    appendAuditLog(
      store,
      account.id,
      'ISSUE_UPDATED',
      `Admin "${activeProfile!.name}" marked issue "${issue.subject}" as ${nextStatus}.`
    );
    saveStore(store);

    res.json({ issue });
  });

  app.delete('/api/admin/issues/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const target = store.userIssues.find((i) => i.id === req.params.id && i.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Issue report not found.' });
      return;
    }

    store.userIssues = store.userIssues.filter((i) => i.id !== target.id);
    appendAuditLog(
      store,
      account.id,
      'ISSUE_DELETED',
      `Admin "${activeProfile!.name}" deleted issue "${target.subject}".`
    );
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/admin/comments', requireAdmin, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const accountComments = store.comments.filter((c) => c.accountId === account.id);
    const counts = {
      all: accountComments.length,
      flagged: accountComments.filter((c) => c.flaggedByProfileIds.length > 0).length,
    };

    const filtered = accountComments
      .filter((c) => {
        if (filter === 'flagged' && c.flaggedByProfileIds.length === 0) return false;
        if (search) {
          const hay = `${c.mediaTitle} ${c.profileName} ${c.body}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      })
      .sort((a, b) => {
        if (filter !== 'all') return b.flaggedByProfileIds.length - a.flaggedByProfileIds.length || b.createdAt - a.createdAt;
        return b.createdAt - a.createdAt;
      })
      .map((c) => serializeAdminComment(c, activeProfile!));

    res.json({ comments: filtered, counts });
  });

  app.delete('/api/admin/comments/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const target = store.comments.find((c) => c.id === req.params.id && c.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    store.comments = store.comments.filter((c) => c.id !== target.id);
    const snippet = target.body.length > 96 ? `${target.body.slice(0, 95)}…` : target.body;
    appendAuditLog(
      store,
      account.id,
      'COMMENT_DELETED',
      `Admin "${activeProfile!.name}" deleted comment by "${target.profileName}" on "${target.mediaTitle}".`
    );
    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'comment_deleted',
      mediaId: target.mediaId,
      mediaTitle: target.mediaTitle,
      summary: `Moderated and removed comment by "${target.profileName}" on "${target.mediaTitle}".`,
      changedFields: [
        { field: 'author', label: 'Author', previousValue: target.profileName, nextValue: 'Removed' },
        { field: 'comment', label: 'Comment', previousValue: snippet, nextValue: 'Deleted' },
        ...(target.flaggedByProfileIds.length > 0
          ? [{ field: 'flags', label: 'Flags', previousValue: `${target.flaggedByProfileIds.length} report(s)`, nextValue: 'Cleared' }]
          : []),
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/admin/analytics', requireAdmin, (req: Request, res: Response) => {
    const { account } = req.auth!;
    const store = loadStore();
    const released = getAccountCatalog(account.id, store);
    const upcoming = getAccountUpcoming(account.id, store);
    const allMedia = [...released, ...upcoming];

    const accountProfileIds = new Set(
      store.profiles.filter((p) => p.accountId === account.id).map((p) => p.id)
    );
    const accountHistory = store.watchHistory.filter((h) => accountProfileIds.has(h.profileId));
    const accountRatings = store.ratings.filter((r) => r.accountId === account.id);
    const accountComments = store.comments.filter((c) => c.accountId === account.id);
    const accountIssues = store.userIssues.filter((i) => i.accountId === account.id);
    const sevenDaysAgo = Date.now() - 7 * 86400_000;
    const recentActivity7d = store.libraryActivity.filter(
      (a) => a.accountId === account.id && a.timestamp >= sevenDaysAgo
    ).length;

    const totalWatchSessions = accountHistory.length;
    const completedSessions = accountHistory.filter((h) => h.completed).length;
    const completionRate = totalWatchSessions > 0 ? Math.round((completedSessions / totalWatchSessions) * 100) : 0;
    const totalViews = allMedia.reduce((sum, m) => sum + (m.viewCount ?? 0), 0);
    const totalRatings = accountRatings.length;
    const averageRating =
      totalRatings > 0
        ? Math.round((accountRatings.reduce((sum, r) => sum + r.rating, 0) / totalRatings) * 10) / 10
        : null;

    const totalEpisodes =
      SERIES_EPISODES.length + store.episodes.filter((ep) => ep.accountId === account.id).length;

    const topWatched = released
      .map((item) => {
        const sessions = accountHistory.filter((h) => h.mediaId === item.id);
        const completed = sessions.filter((h) => h.completed).length;
        return {
          id: item.id,
          title: item.title,
          mediaType: item.mediaType,
          maturityRating: item.maturityRating,
          backdropUrl: item.backdropUrl,
          viewCount: item.viewCount ?? 0,
          watchSessions: sessions.length,
          completionRate: sessions.length > 0 ? Math.round((completed / sessions.length) * 100) : 0,
        };
      })
      .sort((a, b) => b.viewCount - a.viewCount || b.watchSessions - a.watchSessions)
      .slice(0, 6);

    const topRated = allMedia
      .map((item) => {
        const rs = summarizeRatingsForMedia(store, account.id, item.id, '');
        return {
          id: item.id,
          title: item.title,
          mediaType: item.mediaType,
          maturityRating: item.maturityRating,
          backdropUrl: item.backdropUrl,
          averageRating: rs.averageRating ?? 0,
          ratingCount: rs.ratingCount,
        };
      })
      .filter((x) => x.ratingCount > 0)
      .sort((a, b) => b.averageRating - a.averageRating || b.ratingCount - a.ratingCount)
      .slice(0, 6);

    const genreMap = new Map<string, { titleCount: number; viewCount: number }>();
    for (const item of released) {
      for (const g of item.genres) {
        const cur = genreMap.get(g) ?? { titleCount: 0, viewCount: 0 };
        cur.titleCount += 1;
        cur.viewCount += item.viewCount ?? 0;
        genreMap.set(g, cur);
      }
    }
    const maxGenreViews = Math.max(1, ...Array.from(genreMap.values()).map((v) => v.viewCount));
    const genreBreakdown = Array.from(genreMap.entries())
      .map(([genre, stats]) => ({
        genre,
        titleCount: stats.titleCount,
        viewCount: stats.viewCount,
        sharePercent: Math.round((stats.viewCount / maxGenreViews) * 100),
      }))
      .sort((a, b) => b.viewCount - a.viewCount);

    res.json({
      summary: {
        totalTitles: allMedia.length,
        moviesCount: allMedia.filter((m) => m.mediaType === 'movie').length,
        showsCount: allMedia.filter((m) => m.mediaType === 'show').length,
        upcomingCount: upcoming.length,
        customCount: allMedia.filter((m) => m.isCustom).length,
        totalEpisodes,
        totalViews,
        totalWatchSessions,
        completedSessions,
        completionRate,
        averageRating,
        totalRatings,
        totalComments: accountComments.length,
        flaggedComments: accountComments.filter((c) => c.flaggedByProfileIds.length > 0).length,
        openIssues: accountIssues.filter((i) => i.status === 'open').length,
        recentActivity7d,
      },
      topWatched,
      topRated,
      genreBreakdown,
    });
  });

  app.get('/api/admin/export', requireAdmin, (req: Request, res: Response) => {
    const { account } = req.auth!;
    const rawDataset = typeof req.query.dataset === 'string' ? req.query.dataset.trim().toLowerCase() : 'catalog';
    const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'csv';

    if (!['catalog', 'analytics', 'activity'].includes(rawDataset)) {
      res.status(400).json({ error: 'Invalid export dataset.' });
      return;
    }
    if (!['csv', 'json'].includes(rawFormat)) {
      res.status(400).json({ error: 'Invalid export format.' });
      return;
    }

    const escapeCsvCell = (value: unknown): string => {
      const str = value === null || value === undefined ? '' : String(value);
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };

    const store = loadStore();
    const dateStamp = new Date().toISOString().slice(0, 10);
    let rows: Record<string, string | number | boolean | null>[] = [];
    let headers: string[] = [];

    if (rawDataset === 'catalog') {
      const released = getAccountCatalog(account.id, store);
      const upcoming = getAccountUpcoming(account.id, store);
      const allMedia = [...released, ...upcoming];
      headers = [
        'id',
        'title',
        'mediaType',
        'year',
        'maturityRating',
        'country',
        'genres',
        'director',
        'durationLabel',
        'quality',
        'viewCount',
        'popularityScore',
        'isUpcoming',
        'isCustom',
      ];
      rows = allMedia.map((m) => ({
        id: m.id,
        title: m.title,
        mediaType: m.mediaType,
        year: m.year,
        maturityRating: m.maturityRating,
        country: m.country,
        genres: m.genres.join('; '),
        director: m.director,
        durationLabel: m.durationLabel,
        quality: m.quality,
        viewCount: m.viewCount ?? 0,
        popularityScore: m.popularityScore ?? 0,
        isUpcoming: Boolean(m.isUpcoming),
        isCustom: Boolean(m.isCustom),
      }));
    } else if (rawDataset === 'analytics') {
      const released = getAccountCatalog(account.id, store);
      const accountProfileIds = new Set(
        store.profiles.filter((p) => p.accountId === account.id).map((p) => p.id)
      );
      const accountHistory = store.watchHistory.filter((h) => accountProfileIds.has(h.profileId));
      headers = [
        'id',
        'title',
        'mediaType',
        'maturityRating',
        'viewCount',
        'watchSessions',
        'completedSessions',
        'completionRatePct',
        'averageRating',
        'ratingCount',
      ];
      rows = released.map((m) => {
        const sessions = accountHistory.filter((h) => h.mediaId === m.id);
        const completed = sessions.filter((h) => h.completed).length;
        const rs = summarizeRatingsForMedia(store, account.id, m.id, '');
        return {
          id: m.id,
          title: m.title,
          mediaType: m.mediaType,
          maturityRating: m.maturityRating,
          viewCount: m.viewCount ?? 0,
          watchSessions: sessions.length,
          completedSessions: completed,
          completionRatePct: sessions.length > 0 ? Math.round((completed / sessions.length) * 100) : 0,
          averageRating: rs.averageRating,
          ratingCount: rs.ratingCount,
        };
      });
    } else {
      const entries = store.libraryActivity
        .filter((a) => a.accountId === account.id)
        .sort((a, b) => b.timestamp - a.timestamp);
      headers = [
        'id',
        'timestamp',
        'action',
        'adminProfileName',
        'mediaTitle',
        'summary',
        'changedFieldsCount',
        'imageChanged',
      ];
      rows = entries.map((e) => ({
        id: e.id,
        timestamp: new Date(e.timestamp).toISOString(),
        action: e.action,
        adminProfileName: e.adminProfileName,
        mediaTitle: e.mediaTitle,
        summary: e.summary,
        changedFieldsCount: e.changedFields.length,
        imageChanged: e.imageChanged,
      }));
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (rawFormat === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="kinovault-${rawDataset}-${dateStamp}.json"`
      );
      res.send(JSON.stringify({ dataset: rawDataset, exportedAt: new Date().toISOString(), rows }, null, 2));
      return;
    }

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="kinovault-${rawDataset}-${dateStamp}.csv"`
    );
    res.send(csvLines.join('\r\n'));
  });
}
