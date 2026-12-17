# ZentrumHub static-IP proxy

ZentrumHub needs to whitelist a fixed set of IP addresses before they'll
accept API calls. Vercel's own outbound IPs are dynamic and shared across
every Vercel customer, so there's nothing fixed to give ZentrumHub by
default. This folder sets up the cheap alternative to Vercel's own "Static
IPs" add-on (which is $100/month per project, Pro/Enterprise only, plus data
transfer - see the "If this isn't good enough" section at the bottom): a
tiny, locked-down VPS that every ZentrumHub API call routes through, so
ZentrumHub only ever sees requests coming from that one box's IP.

**Cost: roughly £4-6/month**, instead of ~£80-100/month.

## How it works, in plain terms

- Vercel's serverless functions still do all the real work (search, booking,
  content lookups) exactly as today.
- The only change: when one of them calls ZentrumHub, instead of going
  straight to ZentrumHub's servers, it tunnels that one HTTPS connection
  through this box first. ZentrumHub only ever sees the box's IP.
- The box never reads or touches the actual request - it's an encrypted
  tunnel (the technical term is a CONNECT tunnel). The box only ever sees
  "someone wants to talk to nexus.prod.zentrumhub.com", not the API key,
  booking details, or anything inside the request. The account id, API key
  and booking data are exactly as protected as they are today.
- It's locked down so it can only be used for this one purpose: only
  ZentrumHub's own two addresses can be reached through it, a password is
  required, and nothing else on the box is reachable from the internet
  except that one door plus SSH for us to manage it.
- This has been tested locally against the exact config this script
  installs (correct password + ZentrumHub's address → works; wrong address,
  no password, or a wrong password → all correctly refused).

## 1. Get a small VPS

Any of these work - pick whichever's easiest for you to sign up for. All
are well-known, reliable providers with a fixed IP included by default:

| Provider | Smallest plan | Approx. cost |
|---|---|---|
| Hetzner Cloud | CX22 | ~€4.50/month |
| DigitalOcean | Basic Droplet | ~$6/month |
| Vultr | Cloud Compute | ~$6/month |

When creating it: pick **Ubuntu 24.04 LTS**, the cheapest/smallest size
(1 vCPU, 1-2GB RAM is more than enough - this box only relays traffic, it
doesn't run the website), and a region close to wherever ZentrumHub's own
servers are (doesn't need to be exact - just avoid somewhere far away like
a different continent, for latency's sake). Make a note of:
- The box's public IP address (shown right after it's created)
- Root login (either a password the provider emails you, or an SSH key if
  you added one when creating it)

## 2. Run the setup script

SSH into the new box as root, then either paste the contents of
[`setup.sh`](./setup.sh) directly into the terminal, or copy the file over
and run it:

```
scp setup.sh root@<box-ip>:/root/
ssh root@<box-ip>
bash /root/setup.sh
```

It takes a minute or two. At the end it prints something like:

```
This box's static outbound IP (give this to ZentrumHub):

  203.0.113.45

Proxy URL to set as ZENTRUMHUB_PROXY_URL in Vercel:

  http://zentrumhub:<a long random password>@203.0.113.45:3128
```

**Save that second line somewhere safe (a password manager) - it's not shown
again.** Re-running the script generates a new password.

## 3. Give ZentrumHub the IP, and set the env var

1. Send the printed IP address to ZentrumHub (via the distribution list
   Maitrayee set up) to be added to their whitelist, alongside the IP from
   the earlier discussion.
2. In Vercel: `365travel` project → Settings → Environment Variables → add
   `ZENTRUMHUB_PROXY_URL`, value = the full `http://user:pass@ip:3128` line
   above, applied to all environments (Production, Preview, Development).
3. Redeploy (or just wait for the next deploy) so the new env var takes
   effect.

Until that env var is set, nothing changes - every ZentrumHub call goes out
directly from Vercel exactly as it does today. Setting it is what switches
traffic over to the proxy.

## 4. Test it

Once ZentrumHub confirms the IP is whitelisted and the env var is set,
hit the site's own health-check endpoint:

```
curl https://365travel.co/api/zentrumhub-health
```

`"ok": true` means a real search request went out through the proxy and
ZentrumHub accepted it. If it fails, check (in this order): the env var is
set correctly (no typos in the password), ZentrumHub has actually finished
whitelisting the IP on their end, and the box is still running (`ssh` back
in, `systemctl status squid`).

## If the box ever goes down

Every ZentrumHub call will fail until it's back up - this is the real
tradeoff against Vercel's own feature, which has no single point of failure
like this. If that's ever a real problem (frequent outages, or you just
want to stop maintaining a server), the fix is one Vercel dashboard toggle:

1. Vercel → `365travel` project → Settings → Networking → Advanced
   Networking → Static IPs → enable it, pick a region.
2. Give ZentrumHub the IPs Vercel shows you there instead.
3. Remove the `ZENTRUMHUB_PROXY_URL` env var (or leave it - once ZentrumHub
   is whitelisting Vercel's own IPs instead, the proxy box becomes
   unnecessary either way).

That's the $100/month option from the original research - it's always there
as a fallback, nothing about building this proxy forecloses it.

## Maintenance

The script turns on automatic security updates, so this shouldn't need
regular attention. Worth checking in on it occasionally (`ssh` in,
`systemctl status squid fail2ban`) the way you would any small server.
