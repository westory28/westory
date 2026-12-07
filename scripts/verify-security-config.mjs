import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadConfigFromFile } from "vite";

const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const headers = (source) => Object.fromEntries(
  config.headers.find((entry) => entry.source === source).headers.map(({ key, value }) => [key, value]),
);
assert.equal(headers("/(.*)")["X-Content-Type-Options"], "nosniff");
for (const source of ["/", "/index.html"]) {
  assert.equal(headers(source)["X-Frame-Options"], "SAMEORIGIN");
  const policy = headers(source)["Content-Security-Policy"];
  assert.match(policy, /frame-ancestors 'self'/);
  assert.match(policy, /base-uri 'self'/);
  assert.match(policy, /object-src 'none'/);
  // Firebase popups/helpers and PDF workers keep their existing load policy.
  assert.doesNotMatch(policy, /(?:default|script|connect|worker|frame)-src|form-action/);
}
assert.equal(headers("/(.*)")["Content-Security-Policy"], undefined);
// The direct Google sign-in answer arrives on the registered helper path with
// its token in the URL fragment and no query. Only that query-less address is
// served by the app; every address Firebase's helper pages use has a query and
// must keep reaching Firebase.
const directAnswer = config.rewrites[0];
assert.equal(directAnswer.source, "/__/auth/handler");
assert.equal(directAnswer.destination, "/index.html");
const directAnswerMissing = JSON.stringify(directAnswer.missing);
for (const key of ["apiKey", "authType", "state", "code", "error"])
  assert.ok(
    directAnswer.missing.some((entry) => entry.type === "query" && entry.key === key && entry.value === undefined),
    `Firebase helper query ${key} must not be served by the app`,
  );
const directAnswerHeaders = config.headers.find((entry) => entry.source === "/__/auth/handler");
// Same condition: Firebase's own helper page keeps its own headers.
assert.equal(JSON.stringify(directAnswerHeaders.missing), directAnswerMissing);
assert.equal(headers("/__/auth/handler")["X-Frame-Options"], "SAMEORIGIN");
assert.equal(headers("/__/auth/handler")["Content-Security-Policy"], headers("/")["Content-Security-Policy"]);
assert.equal(headers("/__/auth/handler")["Referrer-Policy"], "no-referrer");
assert.deepEqual(config.rewrites[1], {
  source: "/__/auth/:path*",
  destination: "https://history-quiz-yongsin.firebaseapp.com/__/auth/:path*",
});
// Vercel sends header rules on a missing file's 404 as well. Every long-lived
// cache rule needs a rewrite (used only when no file matches) to a function
// whose own no-store header wins, so browsers never keep that 404.
const missingAssetRewrites = config.rewrites.slice(2);
assert.ok(missingAssetRewrites.every((entry) => entry.destination === "/api/missing-asset"));
for (const entry of config.headers) {
  const cacheControl = entry.headers.find(({ key }) => key === "Cache-Control")?.value || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 0);
  if (maxAge > 0)
    assert.ok(
      missingAssetRewrites.some((rewrite) => rewrite.source === entry.source),
      `${entry.source} caches for ${maxAge}s without a no-store 404 fallback`,
    );
}
const missingAssetFunction = readFileSync("api/missing-asset.js", "utf8");
assert.match(missingAssetFunction, /setHeader\("Cache-Control", "no-store"\)/);
assert.match(missingAssetFunction, /status\(404\)/);
assert.equal(headers("/assets/westory-:file*")["Cache-Control"], "public, max-age=31536000, immutable");
// Vite's content-hashed build files sit directly under /assets; unhashed public
// files live in subfolders (for example /assets/weplay/...) and must not match.
// Vercel also sends this header on a missing file's 404, so keep it to one day:
// a 404 cached from a stale tab must heal by itself if a rollback revives the name.
const hashedAssetSource = "/assets/:file([^/]+-[A-Za-z0-9_-]{8}\\.[a-z0-9]+)";
assert.equal(headers(hashedAssetSource)["Cache-Control"], "public, max-age=86400, immutable");
// The older westory-* rule comes later so its one-year value still wins for those files.
const sources = config.headers.map((entry) => entry.source);
assert.ok(sources.indexOf(hashedAssetSource) < sources.indexOf("/assets/westory-:file*"));
const hashedAssetPattern = new RegExp(`^/assets/(${hashedAssetSource.match(/\((.*)\)$/)[1]})$`);
for (const path of ["/assets/main-JdGZQ6q9.js", "/assets/main-B-QB0Ehw.css", "/assets/wisEconomyClient-Dk0Y7MB-.js", "/assets/pretendard-subset-a1B2_c3D.woff2"]) {
  assert.match(path, hashedAssetPattern);
}
for (const path of ["/", "/index.html", "/manifest.webmanifest", "/assets/weplay/naval/plume-frame-1.webp", "/assets/weplay/rhythm/v2/bg-stage.png", "/avatar/minimi-v2/body-01.png"]) {
  assert.doesNotMatch(path, hashedAssetPattern);
}

const sentinel = "westory-security-test-not-a-secret";
const previous = process.env.GEMINI_API_KEY;
process.env.GEMINI_API_KEY = sentinel;
try {
  const resolved = await loadConfigFromFile({ command: "build", mode: "production" });
  assert.ok(resolved);
  assert.equal(resolved.config.server.host, "127.0.0.1");
  assert.equal(resolved.config.define?.["process.env.API_KEY"], undefined);
  assert.equal(resolved.config.define?.["process.env.GEMINI_API_KEY"], undefined);
  assert.ok(!JSON.stringify(resolved.config).includes(sentinel));
} finally {
  if (previous === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = previous;
}
console.log("Security configuration passed: document framing, MIME, auth proxy, cache, and private environment boundary.");
