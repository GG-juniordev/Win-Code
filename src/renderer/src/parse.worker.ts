import { parseSwift, SwiftSyntaxError } from '@preview/parser';

self.onmessage = (e: MessageEvent<{ id: number; path: string; source: string }>) => {
  const { id, path, source } = e.data;
  try {
    self.postMessage({ id, file: parseSwift(path, source) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err), offset: err instanceof SwiftSyntaxError ? err.offset : 0 });
  }
};
