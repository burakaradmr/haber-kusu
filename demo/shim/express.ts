// Express'in bu uygulamada kullanılan kadarı. İstekler ağa çıkmaz, `handle` ile doğrudan buraya gelir.
export interface Req { method: string; path: string; params: Record<string, string>; query: Record<string, string>; body: any; form?: FormData; file?: unknown; header(name: string): undefined }
export interface Res { headersSent: boolean; status(code: number): Res; json(body: unknown): void; end(): void; setHeader(): void; sendFile(): void; download(): void }
type Next = (err?: unknown) => void;
type Handler = (req: Req, res: Res, next: Next) => unknown;
type Layer = { method: string; path: RegExp; names: string[]; run: Handler | RouterLike; error?: boolean };
type Add = (path: string, ...run: Handler[]) => void;
interface RouterLike { layers: Layer[]; get: Add; post: Add; put: Add; patch: Add; delete: Add; use(first: string | Handler, second?: Handler | RouterLike): void; listen(): void }

function compile(path: string, whole: boolean) {
  const names: string[] = [];
  const body = path === "/" ? "" : path.replace(/\/\{\*\w+\}/, "/.*").replace(/:(\w+)/g, (_m, name: string) => (names.push(name), "([^/]+)"));
  return { path: new RegExp(`^${body}${whole ? "/?$" : "(?=/|$)"}`), names };
}

export function Router(): RouterLike {
  const layers: Layer[] = [];
  const add = (method: string): Add => (path, ...run) => { for (const r of run) layers.push({ method, ...compile(path, true), run: r }); };
  return {
    layers,
    get: add("GET"), post: add("POST"), put: add("PUT"), patch: add("PATCH"), delete: add("DELETE"),
    use(first: string | Handler, second?: Handler | RouterLike) {
      const run = (typeof first === "string" ? second : first)!;
      layers.push({ method: "", ...compile(typeof first === "string" ? first : "/", false), run, error: typeof run === "function" && run.length === 4 });
    },
    listen() {},
  };
}

function flat(router: RouterLike, path: string, req: Req): { run: Handler; params: Record<string, string>; error?: boolean }[] {
  return router.layers.flatMap((l) => {
    const found = l.path.exec(path);
    if (!found || (l.method && l.method !== req.method)) return [];
    if (typeof l.run !== "function") return flat(l.run, path.slice(found[0].length) || "/", req);
    return [{ run: l.run, error: l.error, params: Object.fromEntries(l.names.map((n, i) => [n, decodeURIComponent(found[i + 1]!)])) }];
  });
}

export function handle(app: RouterLike, method: string, url: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const { pathname, searchParams } = new URL(url, "http://deneme");
  const form = body instanceof FormData ? body : undefined;
  const req: Req = { method, path: pathname, params: {}, query: Object.fromEntries(searchParams), body: form ? {} : body, form, header: () => undefined };
  return new Promise((done, fail) => {
    let status = 200;
    const end = (value: unknown) => { if (!res.headersSent) { res.headersSent = true; done({ status, body: value }); } };
    const res: Res = { headersSent: false, status(code) { status = code; return res; }, json: end, end: () => end(null), setHeader() {}, sendFile: () => end(null), download: () => end(null) };
    const steps = flat(app, pathname, req);
    const next = (i: number, err?: unknown): void => {
      const step = steps[i];
      if (!step) return void fail(err ?? new Error("Yanıt yok"));
      if (!!step.error !== !!err) return next(i + 1, err);
      req.params = step.params;
      const go: Next = (e) => next(i + 1, e);
      try {
        const out = step.error ? (step.run as unknown as (e: unknown, ...a: unknown[]) => unknown)(err, req, res, go) : step.run(req, res, go);
        if (out instanceof Promise) out.catch(go);
      } catch (e) { go(e); }
    };
    next(0);
  });
}

const pass: Handler = (_req, _res, next) => next();
const express = Object.assign(() => Router(), { json: () => pass, static: () => pass });
export default express;
