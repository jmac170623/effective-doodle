// Searches real ZentrumHub sandbox hotel availability for a known destination,
// then enriches the top results with names/images/star ratings. The API key
// lives only here, server-side, in Vercel's encrypted env vars.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

// Coordinates for the curated destinations the site currently offers.
// (Live destination lookup is blocked on ZentrumHub fixing their autosuggest endpoint.)
const DESTINATIONS = {
  "london, uk": { name: "London", country: "United Kingdom", countryCode: "GB", lat: 51.5072, long: -0.1276 },
  "paris, france": { name: "Paris", country: "France", countryCode: "FR", lat: 48.8566, long: 2.3522 },
  "new york, usa": { name: "New York", country: "United States", countryCode: "US", lat: 40.7128, long: -74.006 },
  "dubai, uae": { name: "Dubai", country: "United Arab Emirates", countryCode: "AE", lat: 25.2048, long: 55.2708 },
  "rome, italy": { name: "Rome", country: "Italy", countryCode: "IT", lat: 41.9028, long: 12.4964 },
  "santorini, greece": { name: "Santorini", country: "Greece", countryCode: "GR", lat: 36.3932, long: 25.4615 },
  "amalfi coast, italy": { name: "Amalfi Coast", country: "Italy", countryCode: "IT", lat: 40.6333, long: 14.6027 },
  "bali, indonesia": { name: "Bali", country: "Indonesia", countryCode: "ID", lat: -8.3405, long: 115.092 },
  "courchevel, france": { name: "Courchevel", country: "France", countryCode: "FR", lat: 45.4147, long: 6.6347 },
  "seychelles": { name: "Seychelles", country: "Seychelles", countryCode: "SC", lat: -4.6796, long: 55.492 },
  "kyoto, japan": { name: "Kyoto", country: "Japan", countryCode: "JP", lat: 35.0116, long: 135.7681 },
  "cape town, south africa": { name: "Cape Town", country: "South Africa", countryCode: "ZA", lat: -33.9249, long: 18.4241 },
};

function resolveDestination(raw) {
  return DESTINATIONS[String(raw || "").trim().toLowerCase()] || null;
}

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

  const q = req.query || {};
  const destinationRaw = q.destination;
  const destination = resolveDestination(destinationRaw);
  const checkIn = q.checkIn;
  const checkOut = q.checkOut;
  let occupancies;
  try {
    occupancies = JSON.parse(q.occupancies || "[]");
  } catch (e) {
    occupancies = [];
  }
  if (!Array.isArray(occupancies) || !occupancies.length) {
    occupancies = [{ numOfAdults: 2, childAges: [] }];
  }

  if (!destination) {
    res.status(400).json({ error: "Unknown destination. Live search currently covers a curated list of places only." });
    return;
  }
  if (!checkIn || !checkOut) {
    res.status(400).json({ error: "Missing checkIn or checkOut date." });
    return;
  }

  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;
  const customerIp = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "127.0.0.1";
  const correlationIdBase = `search-${Date.now()}`;

  try {
    const availabilityRes = await fetch("https://nexus.prod.zentrumhub.com/api/hotel/availability", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        accountId,
        apiKey,
        "customer-ip": customerIp,
        correlationId: correlationIdBase,
      },
      body: JSON.stringify({
        channelId,
        currency: "USD",
        culture: "en-US",
        checkIn,
        checkOut,
        occupancies,
        circularRegion: { centerLat: destination.lat, centerLong: destination.long, radiusInKm: 30 },
        searchLocationDetails: {
          id: destination.name.toLowerCase(),
          name: destination.name,
          fullName: destination.name + ", " + destination.country,
          type: "City",
          state: "",
          country: destination.country,
          coordinates: { lat: destination.lat, long: destination.long },
        },
        nationality: "US",
        countryOfResidence: "US",
        destinationCountryCode: destination.countryCode,
        travelPurpose: "Leisure",
        filterBy: null,
      }),
    });

    if (!availabilityRes.ok) {
      res.status(502).json({ error: "The hotel search didn't come back cleanly. Please try again." });
      return;
    }

    const availability = await availabilityRes.json();
    const hotels = Array.isArray(availability.hotels) ? availability.hotels : [];
    const currency = availability.currency || "USD";
    const token = availability.token || null;

    if (req.query.debugCount) {
      res.status(200).json({ totalHotels: hotels.length });
      return;
    }

    if (!hotels.length) {
      // ZentrumHub returns HTTP 200 with a {code, message} body (no "hotels" key
      // at all) when its own upstream provider failed, as opposed to a genuine
      // empty-availability response. Tell people the truth in that case instead
      // of implying their search dates are the problem.
      const providerIssue = Boolean(availability.code) && !("hotels" in availability);
      res.status(200).json({ destination: destinationRaw, checkIn, checkOut, currency, token, results: [], providerIssue: providerIssue });
      return;
    }

    // Cast a wider net on price (cheapest-first would skew every destination
    // toward hostels/budget chains), then re-rank by quality below once we
    // have star ratings, keeping only the best of this candidate pool.
    const top = hotels
      .slice()
      .sort(function (a, b) { return (a.rate.totalRate || 0) - (b.rate.totalRate || 0); })
      .slice(0, 40);

    const contentRes = await fetch("https://nexus.prod.zentrumhub.com/api/content/hotelcontent/getHotelContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        accountId,
        apiKey,
        "customer-ip": customerIp,
        correlationId: correlationIdBase + "-content",
      },
      body: JSON.stringify({
        hotelIds: top.map(function (h) { return h.id; }),
        channelId,
        culture: "en-US",
        contentFields: ["Basic"],
      }),
    });

    const contentById = {};
    if (contentRes.ok) {
      const content = await contentRes.json();
      (content.hotels || []).forEach(function (h) { contentById[h.id] = h; });
    }

    const results = top
      .map(function (h) {
        const content = contentById[h.id] || {};
        return {
          id: h.id,
          name: content.name || "Hotel " + h.id,
          city: content.contact && content.contact.address && content.contact.address.city ? content.contact.address.city.name : destination.name,
          starRating: content.starRating ? Number(content.starRating) : null,
          propertyType: content.category || content.type || null,
          heroImage: content.heroImage || null,
          totalRate: h.rate.totalRate,
          boardBasis: h.rate.boardBasis ? h.rate.boardBasis.description : null,
          refundable: h.rate.refundability === "Refundable",
          freeBreakfast: Boolean(h.options && h.options.freeBreakfast),
        };
      })
      // Quality first (unrated properties sort last), price as tiebreaker,
      // then keep only the top 12 — this is what actually fixes showing
      // hostels on a site positioned as a high-end booking service.
      .sort(function (a, b) {
        const starDiff = (b.starRating || 0) - (a.starRating || 0);
        return starDiff !== 0 ? starDiff : a.totalRate - b.totalRate;
      })
      .slice(0, 12);

    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json({ destination: destinationRaw, checkIn, checkOut, currency, token, results });
  } catch (err) {
    res.status(502).json({ error: "The hotel search failed to load. Please try again." });
  }
};
