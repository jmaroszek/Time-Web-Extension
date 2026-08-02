import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));

function page(title, body = "", script = "") {
  const titleMarkup = title === null ? "" : `<title>${title}</title>`;
  return `<!doctype html>
<html>
  <head>${titleMarkup}</head>
  <body>
    ${body}
    ${script ? `<script>${script}</script>` : ""}
  </body>
</html>`;
}

function fixture(pathname) {
  if (pathname === "/encoded%20path" || pathname.startsWith("/long/")) {
    return page("Path fixture");
  }
  switch (pathname) {
    case "/basic":
      return page("Basic", '<a id="full-navigation" href="/next">Next</a>');
    case "/next":
      return page("Next", '<a id="back-to-basic" href="/basic">Basic</a>');
    case "/spa":
      return page(
        "SPA",
        `
          <button id="push">Push</button>
          <button id="replace">Replace</button>
          <button id="query-hash">Query and hash</button>
          <button id="title-change">Title</button>
          <button id="rapid-title">Rapid title</button>
          <button id="remove-marker">Remove marker</button>
          <button id="hostile-title">Hostile marker title</button>
          <iframe id="child-frame" src="/frame.html"></iframe>
        `,
        `
          document.querySelector('#push').addEventListener('click', () => {
            history.pushState({}, '', '/spa-pushed?token=private#secret');
          });
          document.querySelector('#replace').addEventListener('click', () => {
            history.replaceState({}, '', '/spa-replaced?token=private#secret');
          });
          document.querySelector('#query-hash').addEventListener('click', () => {
            history.pushState({}, '', '/spa?token=private#secret');
          });
          document.querySelector('#title-change').addEventListener('click', () => {
            document.title = 'Changed title';
          });
          document.querySelector('#rapid-title').addEventListener('click', () => {
            document.title = 'First title';
            document.title = 'Second title';
            document.title = 'Final title';
          });
          document.querySelector('#remove-marker').addEventListener('click', () => {
            const before = document.title;
            const stripped = before.replace(/ ?\\[\\[.*:TIME_URL_V1\\]\\]$/, '');
            // Recorded so the suite can prove the page really stripped the
            // marker. This handler once targeted the superseded prefix grammar
            // and silently removed nothing, leaving the assertion vacuous.
            window.markerRemovalStripped = stripped !== before;
            document.title = stripped;
          });
          document.querySelector('#hostile-title').addEventListener('click', () => {
            // A terminal suffix whose only candidate is invalid, opening the
            // title so there is no "[[" left of it. The right-to-left scan must
            // retire that last opening and fail closed rather than spin.
            document.title = '[[not a url:TIME_URL_V1]]';
          });
          window.scheduleHiddenPathChange = () => {
            setTimeout(() => history.pushState({}, '', '/hidden-path'), 100);
          };
        `
      );
    case "/frame.html":
      return page("Frame");
    case "/no-title":
      return page(
        null,
        '<button id="create-title">Create title</button>',
        `
          document.querySelector('#create-title').addEventListener('click', () => {
            const title = document.createElement('title');
            title.textContent = 'Created later';
            document.head.append(title);
          });
        `
      );
    default:
      return null;
  }
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("Fixture server did not expose a TCP port"));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

export async function startFixtureServers() {
  const requests = [];
  const handler = (scheme) => (request, response) => {
    const url = new URL(request.url ?? "/", `${scheme}://localhost`);
    requests.push({ scheme, pathname: url.pathname });
    if (url.pathname === "/favicon.ico") {
      response.writeHead(204).end();
      return;
    }
    const body = fixture(url.pathname);
    if (body === null) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    });
    response.end(body);
  };

  const key = await readFile(path.join(directory, "localhost-key.pem"));
  const cert = await readFile(path.join(directory, "localhost-cert.pem"));
  const httpServer = createHttpServer(handler("http"));
  const httpsServer = createHttpsServer({ key, cert }, handler("https"));
  const [httpPort, httpsPort] = await Promise.all([
    listen(httpServer),
    listen(httpsServer)
  ]);

  return {
    httpOrigin: `http://127.0.0.1:${httpPort}`,
    httpsOrigin: `https://127.0.0.1:${httpsPort}`,
    requests,
    async close() {
      await Promise.all([close(httpServer), close(httpsServer)]);
    }
  };
}
