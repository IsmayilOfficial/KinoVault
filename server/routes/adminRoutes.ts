import type { Express } from 'express';
import { registerAdminMediaRoutes } from './admin/adminMediaRoutes.ts';
import { registerAdminModerationRoutes } from './admin/adminModerationRoutes.ts';
import { registerAdminPlaybackRoutes } from './admin/adminPlaybackRoutes.ts';

export function registerAdminRoutes(app: Express): void {
  registerAdminMediaRoutes(app);
  registerAdminPlaybackRoutes(app);
  registerAdminModerationRoutes(app);
}
