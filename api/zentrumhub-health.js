// Server-side only: proves the ZentrumHub API key/account/channel work,
// without ever sending them to the browser. Hits the real sandbox
// Availability endpoint with a fixed test search (Dubai, 2 adults).
const zentrumhubFetch = require("./_lib/zentrumhub-fetch");

module.exports = async function handler(req, res) {
  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;

  if (!apiKey || !accountId || !channelId) {
    res.status(500).json({ ok: false, step: 'config', error: 'ZentrumHub credentials are not configured on the server.' });
    return;
  }

  const checkIn = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const checkOut = new Date(Date.now() + 31 * 86400000).toISOString().slice(0, 10);
  const customerIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '127.0.0.1';

  try {
    const upstream = await zentrumhubFetch('https://nexus.prod.zentrumhub.com/api/hotel/availability', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        accountId,
        apiKey,
        'customer-ip': customerIp,
        correlationId: `health-${Date.now()}`,
      },
      body: JSON.stringify({
        channelId,
        currency: 'USD',
        culture: 'en-US',
        checkIn,
        checkOut,
        occupancies: [{ numOfAdults: 2, childAges: [] }],
        circularRegion: { centerLat: 25.2048, centerLong: 55.2708, radiusInKm: 30 },
        searchLocationDetails: {
          id: 'dubai',
          name: 'Dubai',
          fullName: 'Dubai, United Arab Emirates',
          type: 'City',
          state: '',
          country: 'United Arab Emirates',
          coordinates: { lat: 25.2048, long: 55.2708 },
        },
        nationality: 'US',
        countryOfResidence: 'US',
        destinationCountryCode: 'AE',
        travelPurpose: 'Leisure',
        filterBy: null,
      }),
    });

    const text = await upstream.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* leave as null, report raw length instead */ }

    res.status(200).json({
      ok: upstream.ok,
      httpStatus: upstream.status,
      resultKeys: body && typeof body === 'object' ? Object.keys(body) : null,
      rawLength: body ? undefined : text.length,
    });
  } catch (err) {
    res.status(502).json({ ok: false, step: 'network', error: err.message });
  }
};
