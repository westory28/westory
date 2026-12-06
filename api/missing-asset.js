// vercel.json rewrites send long-cached asset paths here only when no deployed
// file matches. Vercel applies header rules to a plain 404 too, so a missing
// chunk used to stay cached in the browser for a day. A function's own
// Cache-Control replaces the header rule, so this 404 is never kept.
export default function handler(_request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "text/plain; charset=utf-8");
  response.status(404).send("Not Found");
}
