// Enforce a byte limit on the raw contact request before FormData parses it.
// Content-Length is only a cheap first check because chunked or misdeclared
// bodies must still be bounded while they are read.
export const CONTACT_REQUEST_LIMIT_BYTES = 32 * 1024;

export class ContactRequestTooLargeError extends Error {
  constructor() {
    super("Contact request body exceeds the allowed size");
    this.name = "ContactRequestTooLargeError";
  }
}

export async function limitContactRequest(
  request: Request,
  maxBytes = CONTACT_REQUEST_LIMIT_BYTES,
): Promise<Request> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength) {
    const length = Number(declaredLength);
    if (Number.isFinite(length) && length > maxBytes) {
      throw new ContactRequestTooLargeError();
    }
  }

  const body = request.body;
  if (!body) return request;

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ContactRequestTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: bytes,
  });
}
