// Simple in-memory per-IP rate limiter. Not perfectly distributed across
// Vercel's serverless instances/cold starts, but stops naive scripted abuse
// of endpoints that call ZentrumHub's metered API.
const buckets = new Map();

function rateLimit(ip, limit, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(ip);
  if (!bucket || now - bucket.start > windowMs) {
    buckets.set(ip, { start: now, count: 1 });
    return true;
  }
  bucket.count++;
  return bucket.count <= limit;
}

function clientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
}

module.exports = { rateLimit, clientIp };
