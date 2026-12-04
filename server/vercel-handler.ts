import { handleApiRequest } from './api-handler';

function adaptParsedBodyRequest(req: any): any {
  if (req?.body === undefined || typeof req?.on !== 'function') return req;

  const originalOn = req.on.bind(req);
  const listeners: Record<string, Array<(chunk?: any) => void>> = {};
  let emitted = false;
  req.on = (event: string, listener: (chunk?: any) => void) => {
    if (event !== 'data' && event !== 'end') return originalOn(event, listener);
    (listeners[event] ||= []).push(listener);
    if (event === 'end' && !emitted) {
      emitted = true;
      process.nextTick(() => {
        const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
        for (const dataListener of listeners.data || []) dataListener(Buffer.from(body));
        for (const endListener of listeners.end || []) endListener();
      });
    }
    return req;
  };
  req.destroy = () => req;
  return req;
}

export async function vercelHandler(path: string, req: any, res: any): Promise<void> {
  const adaptedReq = adaptParsedBodyRequest(req);
  adaptedReq.url = path;
  await handleApiRequest(adaptedReq, res, () => {
    if (!res.writableEnded) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Endpoint não encontrado.' }));
    }
  });
}
