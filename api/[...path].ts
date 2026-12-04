import { vercelHandler } from '../server/vercel-handler.js';

export default async function handler(req: any, res: any): Promise<void> {
  await vercelHandler(req.url?.split('?')[0] || '/api', req, res);
}
