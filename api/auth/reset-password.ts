import { vercelHandler } from '../../server/vercel-handler';

export default async function handler(req: any, res: any): Promise<void> {
  await vercelHandler('/api/auth/reset-password', req, res);
}
