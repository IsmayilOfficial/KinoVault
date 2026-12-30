import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  authRateLimiter,
  buildAuthPayload,
  createSessionForAccount,
  DUMMY_PASSWORD_HASH,
  requireAuth,
  requireCsrf,
  summarizeUserAgent,
  verifySameOriginForAuth,
} from '../context.ts';
import {
  clearSessionCookie,
  generateRandomToken,
  getClientIpHash,
  hashSecret,
  hashToken,
  PIN_MAX_FAILURES,
  RESET_TOKEN_TTL_MS,
  sanitizeDisplayText,
  timingSafeStringEqual,
  validateEmail,
  validatePasswordStrength,
  verifySecret,
} from '../security.ts';
import {
  appendAuditLog,
  ensureDemoHousehold,
  loadStore,
  saveStore,
  type AccountRecord,
  type ProfileRecord,
} from '../store.ts';

export function registerAuthRoutes(app: Express): void {
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    if (!req.auth) {
      res.json({ authenticated: false });
      return;
    }
    res.json(buildAuthPayload(req.auth.account, req.auth.session));
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`register:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many registration attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const email = validateEmail(req.body?.email);
    const displayName = sanitizeDisplayText(req.body?.displayName, 40);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Household name must be at least 2 characters.' });
      return;
    }
    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    if (store.accounts.some((a) => a.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = Date.now();
    const accountId = crypto.randomUUID();
    const account: AccountRecord = {
      id: accountId,
      email,
      displayName,
      passwordHash: hashSecret(password),
      isDemo: false,
      createdAt: now,
    };

    const primaryProfile: ProfileRecord = {
      id: crypto.randomUUID(),
      accountId,
      name: displayName.split(' ')[0] || 'Owner',
      avatarKey: 'crimson',
      isKids: false,
      maxRating: 'R',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: true,
      createdAt: now,
    };

    const kidsProfile: ProfileRecord = {
      id: crypto.randomUUID(),
      accountId,
      name: 'Kids',
      avatarKey: 'amber',
      isKids: true,
      maxRating: 'PG',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: now + 1,
    };

    store.accounts.push(account);
    store.profiles.push(primaryProfile, kidsProfile);
    appendAuditLog(store, accountId, 'ACCOUNT_REGISTERED', `Household created for ${email}.`);
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, accountId, null);
    res.status(201).json(buildAuthPayload(account, session, rawToken));
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const email = validateEmail(req.body?.email) ?? '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`login:${ipHash}:${email || 'anon'}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many sign-in attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    if (!email || !password || password.length > 128) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const store = loadStore();
    const account = store.accounts.find((a) => a.email === email && !a.isDemo);
    const valid = account
      ? verifySecret(password, account.passwordHash)
      : verifySecret(password, DUMMY_PASSWORD_HASH) && false;

    if (!account || !valid) {
      if (account) {
        appendAuditLog(store, account.id, 'LOGIN_FAILED', 'Incorrect password attempt.');
        saveStore(store);
      }
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    appendAuditLog(store, account.id, 'SIGN_IN', `Signed in from ${summarizeUserAgent(req.headers['user-agent'])}.`);
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, account.id, null);
    res.json(buildAuthPayload(account, session, rawToken));
  });

  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`forgot:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many reset requests. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const email = validateEmail(req.body?.email);
    if (!email) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    store.passwordResets = store.passwordResets.filter((r) => r.expiresAt > now && r.usedAt === null);

    const account = store.accounts.find((a) => a.email === email && !a.isDemo);

    if (account) {
      store.passwordResets = store.passwordResets.filter((r) => r.accountId !== account.id);
      const rawResetToken = generateRandomToken(24);
      store.passwordResets.push({
        id: crypto.randomUUID(),
        accountId: account.id,
        tokenHash: hashToken(rawResetToken),
        expiresAt: now + RESET_TOKEN_TTL_MS,
        usedAt: null,
        createdAt: now,
      });
      appendAuditLog(store, account.id, 'PASSWORD_RESET_REQUESTED', 'Single-use password reset token issued (15m TTL).');
      saveStore(store);
    }

    res.json({
      ok: true,
      message: 'If an account matches that email, a single-use reset token has been generated (expires in 15 minutes).',
    });
  });

  app.post('/api/auth/reset-password', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`reset:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many reset attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!/^[a-f0-9]{48}$/i.test(token)) {
      res.status(400).json({ error: 'Invalid or malformed reset token.' });
      return;
    }

    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const tokenHash = hashToken(token);
    const record = store.passwordResets.find(
      (r) => timingSafeStringEqual(r.tokenHash, tokenHash) && r.usedAt === null && r.expiresAt > now
    );

    if (!record) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }

    const account = store.accounts.find((a) => a.id === record.accountId && !a.isDemo);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    record.usedAt = now;
    account.passwordHash = hashSecret(newPassword);
    store.sessions = store.sessions.filter((s) => s.accountId !== account.id);
    appendAuditLog(store, account.id, 'PASSWORD_RESET_COMPLETED', 'Password updated via reset token; all sessions revoked.');
    saveStore(store);

    res.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' });
  });

  app.post('/api/auth/demo', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`demo:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Please wait ${rate.retryAfterSec}s before starting another demo session.` });
      return;
    }

    const store = loadStore();
    const demoAccount = ensureDemoHousehold(store);
    appendAuditLog(store, demoAccount.id, 'DEMO_SESSION', 'Demo household session started.');
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, demoAccount.id, null);
    res.json(buildAuthPayload(demoAccount, session, rawToken));
  });

  app.post('/api/auth/logout', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const store = loadStore();
    const { account, session } = req.auth!;
    store.sessions = store.sessions.filter((s) => s.id !== session.id);
    appendAuditLog(store, account.id, 'SIGN_OUT', 'Session terminated by user.');
    saveStore(store);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.get('/api/security/overview', requireAuth, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile?.isKids) {
      res.status(403).json({ error: 'Security controls are restricted for Kids profiles.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const sessions = store.sessions
      .filter((s) => s.accountId === account.id && s.expiresAt > now)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((s) => ({
        id: s.id,
        isCurrent: s.id === session.id,
        device: s.userAgent,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
      }));

    const auditLogs = store.auditLogs
      .filter((l) => l.accountId === account.id)
      .slice(0, 20);

    res.json({
      sessions,
      auditLogs,
      controls: {
        passwordKdf: 'scrypt (N=16384, r=8, p=1, 64-byte key)',
        sessionCookie: 'HttpOnly + SHA-256 Server Hash + 256-bit CSPRNG',
        csrfProtection: 'Per-Session Timing-Safe Synchronizer Token',
        streamGuard: 'HMAC-SHA256 120s Signed Stream Ticket + HTTP 206 Path Guard',
        maturityGuard: 'Server-Enforced Profile Rating, Genre Block & Daily Quota Gate',
        pinBruteForceLockout: `${PIN_MAX_FAILURES} attempts / 5m lockout`,
      },
    });
  });

  app.delete('/api/security/sessions/:sessionId', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Primary household profile required to revoke sessions.' });
      return;
    }

    if (req.params.sessionId === session.id) {
      res.status(400).json({ error: 'Use Sign Out to end your current session.' });
      return;
    }

    const store = loadStore();
    const target = store.sessions.find((s) => s.id === req.params.sessionId && s.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    store.sessions = store.sessions.filter((s) => s.id !== target.id);
    appendAuditLog(store, account.id, 'SESSION_REVOKED', `Revoked session (${target.userAgent}).`);
    saveStore(store);

    res.json({ ok: true });
  });

  app.post('/api/security/password', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Primary household profile required to change account password.' });
      return;
    }
    if (account.isDemo) {
      res.status(400).json({ error: 'Demo household password cannot be changed. Create a personal account to customize credentials.' });
      return;
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!verifySecret(currentPassword, account.passwordHash)) {
      res.status(403).json({ error: 'Current password is incorrect.' });
      return;
    }

    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    const dbAccount = store.accounts.find((a) => a.id === account.id);
    if (!dbAccount) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    dbAccount.passwordHash = hashSecret(newPassword);
    const newCsrf = generateRandomToken(32);
    store.sessions = store.sessions.filter((s) => s.accountId !== account.id || s.id === session.id);
    const dbSession = store.sessions.find((s) => s.id === session.id);
    if (dbSession) {
      dbSession.csrfToken = newCsrf;
    }

    appendAuditLog(store, account.id, 'PASSWORD_CHANGED', 'Password updated; other active sessions revoked.');
    saveStore(store);

    res.json({ ok: true, csrfToken: newCsrf });
  });
}
