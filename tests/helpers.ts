import type { VercelRequest, VercelResponse } from "@vercel/node";

export interface MockResponse {
  statusCode: number;
  body: any;
  headers: Record<string, string>;
}

export function mockRequest(init: {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  query?: Record<string, string>;
}): VercelRequest {
  return {
    method: init.method ?? "GET",
    headers: init.headers ?? {},
    body: init.body,
    query: init.query ?? {},
    cookies: {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as VercelRequest;
}

export function mockResponse(): VercelResponse & MockResponse {
  const res: any = {
    statusCode: 200,
    body: undefined,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
      return res;
    },
  };
  return res;
}

export async function call(
  handler: (req: VercelRequest, res: VercelResponse) => unknown,
  init: Parameters<typeof mockRequest>[0]
): Promise<MockResponse> {
  const res = mockResponse();
  await handler(mockRequest(init), res);
  return res;
}
