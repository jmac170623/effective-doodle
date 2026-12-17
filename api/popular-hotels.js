// Powers the homepage "Popular Hotels" section with real ZentrumHub data
// instead of fabricated example cards. Picks one well-reviewed hotel from
// each of a handful of curated destinations, using a rolling date window so
// results stay bookable. Heavily cached (see Cache-Control below) since this
// triggers a real search + paid content lookup per destination on a cache
// miss - it should only actually hit ZentrumHub a couple of times an hour,
// no matter how much homepage traffic there is.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];
const zentrumhubFetch = require("./_lib/zentrumhub-fetch");

const FEATURED_DESTINATIONS = [
  { key: "london, uk", name: "London", country: "United Kingdom", lat: 51.5072, long: -0.1276, countryCode: "GB" },
  { key: "rome, italy", name: "Rome", country: "Italy", lat: 41.9028, long: 12.4964, countryCode: "IT" },
  { key: "santorini, greece", name: "Santorini", country: "Greece", lat: 36.3932, long: 25.4615, countryCode: "GR" },
  { key: "dubai, uae", name: "Dubai", country: "United Arab Emirates", lat: 25.2048, long: 55.2708, countryCode: "AE" },
  { key: "bali, indonesia", name: "Bali", country: "Indonesia", lat: -8.3405, long: 115.092, countryCode: "ID" },
  { key: "kyoto, japan", name: "Kyoto", country: "Japan", lat: 35.0116, long: 135.7681, countryCode: "JP" },
];

function addDays(base, days) {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function fetchBestHotel(dest, checkIn, checkOut, apiKey, accountId, channelId, customerIp) {
  const correlationId = "popular-" + dest.key.replace(/\W+/g, "-") + "-" + Date.now();

  const availabilityRes = await zentrumhubFetch("https://nexus.prod.zentrumhub.com/api/hotel/availability", {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      accountId,
      apiKey,
      "customer-ip": customerIp,
      correlationId,
    },
    body: JSON.stringify({
      channelId,
      currency: "USD",
      culture: "en-US",
      checkIn,
      checkOut,
      occupancies: [{ numOfAdults: 2, childAges: [] }],
      circularRegion: { centerLat: dest.lat, centerLong: dest.long, radiusInKm: 30 },
      searchLocationDetails: {
        id: dest.name.toLowerCase(), name: dest.name, fullName: dest.name + ", " + dest.country,
        type: "City", state: "", country: dest.country, coordinates: { lat: dest.lat, long: dest.long },
      },
      nationality: "US", countryOfResidence: "US", destinationCountryCode: dest.countryCode,
      travelPurpose: "Leisure", filterBy: null,
    }),
  });
  if (!availabilityRes.ok) {
    console.error("popular-hotels: " + dest.key + " availability HTTP " + availabilityRes.status + ": " + (await availabilityRes.text()).slice(0, 300));
    return null;
  }
  const availability = await availabilityRes.json();
  const hotels = Array.isArray(availability.hotels) ? availability.hotels : [];
  if (!hotels.length) {
    console.error("popular-hotels: " + dest.key + " no hotels in availability response: " + JSON.stringify(availability).slice(0, 300));
    return null;
  }

  // Sample a handful of candidates (cheapest-first is the API's default
  // order) rather than paying for a content lookup on every result, then
  // pick whichever of those has the best star rating with a real photo.
  const candidates = hotels.slice(0, 8);

  const contentRes = await zentrumhubFetch("https://nexus.prod.zentrumhub.com/api/content/hotelcontent/getHotelContent", {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      accountId,
      apiKey,
      "customer-ip": customerIp,
      correlationId: correlationId + "-content",
    },
    body: JSON.stringify({
      hotelIds: candidates.map(function (h) { return h.id; }),
      channelId,
      culture: "en-US",
      contentFields: ["Basic"],
    }),
  });
  if (!contentRes.ok) {
    console.error("popular-hotels: " + dest.key + " content HTTP " + contentRes.status + ": " + (await contentRes.text()).slice(0, 300));
    return null;
  }
  const content = await contentRes.json();
  const withContent = (content.hotels || [])
    .filter(function (h) { return h.heroImage && h.name; })
    .sort(function (a, b) { return (Number(b.starRating) || 0) - (Number(a.starRating) || 0); });

  const best = withContent[0];
  if (!best) {
    console.error("popular-hotels: " + dest.key + " no candidate had both heroImage and name: " + JSON.stringify(content).slice(0, 300));
    return null;
  }

  return {
    name: best.name,
    city: dest.name,
    country: dest.country,
    starRating: best.starRating ? Number(best.starRating) : null,
    propertyType: best.category || best.type || null,
    heroImage: best.heroImage,
  };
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

  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;
  const customerIp = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "127.0.0.1";

  const checkIn = addDays(new Date(), 30);
  const checkOut = addDays(new Date(), 33);

  try {
    const results = await Promise.all(
      FEATURED_DESTINATIONS.map(function (dest) {
        return fetchBestHotel(dest, checkIn, checkOut, apiKey, accountId, channelId, customerIp).catch(function (err) {
          console.error("popular-hotels: " + dest.key + " failed: " + (err && err.message));
          return null;
        });
      })
    );

    const hotels = results
      .map(function (hotel, i) {
        if (!hotel) return null;
        return Object.assign({}, hotel, { destinationKey: FEATURED_DESTINATIONS[i].key, checkIn: checkIn, checkOut: checkOut });
      })
      .filter(Boolean);

    // Cached hard when every destination came back clean: this is marketing
    // content, not live pricing, and every cache miss costs real ZentrumHub
    // API calls across six destinations. But a transient provider hiccup
    // (seen in testing - one destination returning "No results" when every
    // other call that same second succeeded) must NOT get locked in behind
    // an hour-long cache; a short cache lets it self-heal on the next request
    // instead of showing "unavailable" for an hour over one blip.
    const allSucceeded = hotels.length === FEATURED_DESTINATIONS.length;
    res.setHeader("Cache-Control", allSucceeded
      ? "public, max-age=3600, stale-while-revalidate=86400"
      : "public, max-age=60");
    res.status(200).json({ hotels: hotels, checkIn: checkIn, checkOut: checkOut });
  } catch (err) {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json({ hotels: [], checkIn: checkIn, checkOut: checkOut });
  }
};
