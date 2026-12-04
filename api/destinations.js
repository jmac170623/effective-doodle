// Public endpoint, no API key needed for ZentrumHub's location autosuggest —
// proxied through our own backend so the frontend only ever talks to our domain.
const { rateLimit, clientIp } = require("./_rateLimit");
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (!rateLimit(clientIp(req), 60, 60000)) {
    res.status(429).json({ suggestions: [], error: "Too many requests, please slow down." });
    return;
  }

  const term = req.query && req.query.term ? String(req.query.term).trim() : "";

  if (term.length < 2) {
    res.status(200).json({ suggestions: [] });
    return;
  }

  try {
    const upstream = await fetch(
      "https://autosuggest.travel.zentrumhub.com/api/locations/locationcontent/autosuggest?term=" + encodeURIComponent(term),
      { headers: { accountId: process.env.ZENTRUMHUB_ACCOUNT_ID } }
    );

    if (!upstream.ok) {
      if (req.query && req.query.debug) {
        const text = await upstream.text().catch(function () { return ""; });
        res.status(200).json({ suggestions: [], debugStatus: upstream.status, debugBody: text.slice(0, 500) });
        return;
      }
      res.status(200).json({ suggestions: [] });
      return;
    }

    const data = await upstream.json();
    const raw = Array.isArray(data.locationSuggestions) ? data.locationSuggestions : [];

    const suggestions = raw.slice(0, 8).map(function (loc) {
      return {
        id: loc.id,
        name: loc.name,
        fullName: loc.fullName || loc.name,
        type: loc.type,
        country: loc.country,
        coordinates: loc.coordinates || null,
      };
    });

    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json({ suggestions: suggestions });
  } catch (err) {
    res.status(200).json({ suggestions: [], debugError: req.query && req.query.debug ? err.message : undefined });
  }
};
