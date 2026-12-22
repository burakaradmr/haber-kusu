import type { IncomingHttpHeaders } from "node:http";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Açık duran başka bir web sitesi, tarayıcı üzerinden bu bilgisayardaki uygulamaya ulaşamasın. */
export function fromThisComputer(headers: IncomingHttpHeaders): boolean {
  const { host = "", origin } = headers;
  return LOCAL.test(host) && (!origin || LOCAL.test(origin.replace(/^https?:\/\//, "")));
}
