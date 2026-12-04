import { handleApiRequest } from './api-handler.js';

function adaptParsedBodyRequest(req: any): any {
  if (!req || typeof req.on !== 'function') return req;

  // O runtime da Vercel pode expor propriedades somente para leitura.
  // Use uma fachada para que o handler comum possa receber uma URL específica
  // sem alterar o objeto original da requisição.
  const adapted = Object.assign(Object.create(req), req);
  if (req.body === undefined) return adapted;

  const originalOn = req.on.bind(req);
  const listeners: Record<string, Array<(chunk?: any) => void>> = {};
  let emitted = false;
  adapted.on = (event: string, listener: (chunk?: any) => void) => {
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
    return adapted;
  };
  adapted.destroy = () => adapted;
  return adapted;
}

export async function vercelHandler(path: string, req: any, res: any): Promise<void> {
  const adaptedReq = adaptParsedBodyRequest(req);
  adaptedReq.url = path;
  try {
    await handleApiRequest(adaptedReq, res, () => {
      if (!res.writableEnded) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Endpoint não encontrado.' }));
      }
    });
  } catch (error) {
    console.error('API invocation failed', error);
    if (!res.writableEnded) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Não foi possível concluir a solicitação. Tente novamente.' }));
    }
  }
}
