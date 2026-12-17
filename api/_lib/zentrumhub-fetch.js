// Routes outbound calls to ZentrumHub through a static-IP forward proxy when
// one is configured, so ZentrumHub can whitelist a fixed set of addresses
// instead of Vercel's dynamic serverless egress IPs. With ZENTRUMHUB_PROXY_URL
// unset (the default, unless/until a proxy box exists) this is byte-for-byte
// the same as calling fetch() directly - today's behaviour is unchanged.
//
// The proxy only ever sees an HTTPS CONNECT tunnel (host + port), never the
// decrypted request: TLS to ZentrumHub is negotiated end-to-end through the
// tunnel, so the account id/API key/booking data never touch the proxy box
// in plaintext. See infra/zentrumhub-proxy/README.md for the proxy itself.
// Node's built-in global fetch carries its own bundled copy of undici, which
// isn't interchangeable with the undici package installed from npm - handing
// Node's fetch a dispatcher built by the npm package throws ("invalid
// onRequestStart method"), confirmed in testing. So the proxied path uses
// undici's own fetch end-to-end instead of the global one; the no-op path
// below is untouched and still calls the exact same global fetch as before.
let proxied = null;

function getProxiedFetch() {
  const proxyUrl = process.env.ZENTRUMHUB_PROXY_URL;
  if (!proxyUrl) return null;
  if (!proxied) {
    const { fetch: undiciFetch, ProxyAgent } = require("undici");
    const dispatcher = new ProxyAgent(proxyUrl);
    proxied = function (url, options) {
      return undiciFetch(url, Object.assign({}, options, { dispatcher }));
    };
  }
  return proxied;
}

module.exports = async function zentrumhubFetch(url, options) {
  const proxiedFetch = getProxiedFetch();
  if (!proxiedFetch) return fetch(url, options || {});
  return proxiedFetch(url, options || {});
};
