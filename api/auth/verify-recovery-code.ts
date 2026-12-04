import { vercelHandler } from '../../server/vercel-handler.js';

export default async function handler(req: any, res: any): Promise<void> {
  await vercelHandler('/api/auth/verify-recovery-code', req, res);
}
