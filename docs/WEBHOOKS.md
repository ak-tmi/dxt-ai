# DXT360 webhooks: guide and training notes

A webhook sends a message to an address you own the moment something happens in DXT360, so your systems do not
have to keep asking. This guide covers setting one up, what arrives, how to check it is genuine, and a short
exercise to run in a training session.

## 1. Set one up

1. Open Setup → Webhooks.
2. Enter the address to send to. It must be `https://`. (`http://localhost…` works for testing on your own computer.)
3. Tick the events you want and, if needed, the campaigns.
4. Add it and **copy the signing secret**. It is shown once.
5. Press **Send test**. "Recent deliveries" shows the result.

## 2. Events

| Event | Sent when | `data` |
|---|---|---|
| `mentions.new` | New mentions arrive (checked about once a minute) | `count`, `mentions[]` (at most 50 per delivery) |
| `mention.negative` | A new mention has negative sentiment | `count`, `mentions[]` |
| `volume.spike` | This hour's volume is at least twice the average of the previous 24 hours, and at least 30 | `hourStart`, `mentions`, `averagePerHour`, `timesAverage` |
| `webhook.test` | You press Send test | `message`, `events` |

Each mention carries `id`, `publishedAt`, `channel`, `author`, `title`, `text` (first 280 characters), `url`,
`sentiment`, `campaigns`, `engagement` and `reach`. Use the API (`GET /api/v1/messages`) for more.

Mentions from accounts you excluded are not sent. A first load of history does not fire events; only mentions that
arrive afterwards do.

## 3. What a delivery looks like

```
POST /hooks/dxt360
Content-Type: application/json
X-DXT-Event: mentions.new
X-DXT-Delivery: 7b1e6c1e-…            (unique per delivery; the same on retries)
X-DXT-Timestamp: 1795678090           (unix seconds)
X-DXT-Signature: sha256=5d41402abc…

{"id":"7b1e6c1e-…","event":"mentions.new","createdAt":"2026-11-27T03:10:00.000Z","data":{"count":2,"mentions":[…]}}
```

Answer with any `2xx` status within 5 seconds. Anything else is retried twice, after 5 seconds and after 30
seconds. Do slow work after answering. Because of retries, the same delivery can arrive more than once: use
`X-DXT-Delivery` (or `id`) to ignore repeats.

## 4. Check the signature

The signature proves the delivery came from DXT360 and was not changed on the way. Compute HMAC-SHA256 over
`"<X-DXT-Timestamp>.<raw body>"` with your signing secret, and compare it with the header. Also reject timestamps
more than 5 minutes old, so a captured delivery cannot be replayed later.

Node.js:

```js
import crypto from 'node:crypto';

function genuine(rawBody, headers, secret) {
  const ts = headers['x-dxt-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  const got = String(headers['x-dxt-signature'] || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
```

Python:

```python
import hmac, hashlib, time

def genuine(raw_body: bytes, headers, secret: str) -> bool:
    ts = headers.get("X-DXT-Timestamp", "")
    if abs(time.time() - int(ts or 0)) > 300:
        return False
    want = "sha256=" + hmac.new(secret.encode(), ts.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(headers.get("X-DXT-Signature", ""), want)
```

Use the raw request body exactly as received; re-serialising the JSON changes the bytes and the check fails.

## 5. Safety rules

- Only `https://` addresses are accepted (plus `http://localhost` for testing).
- Addresses on private networks are refused, and redirects are not followed.
- The signing secret is shown once. If it is lost or leaks, remove the webhook and add it again for a new one.

## 6. Training exercise (about 30 minutes)

1. **Receive.** Start a small receiver on your computer that prints what it gets and answers `200`.
2. **Connect.** Add `http://localhost:<port>/hooks/dxt360` as a webhook with all three events and copy the secret.
3. **Test.** Press Send test. Check the receiver printed a `webhook.test` delivery and Setup shows "Delivered".
4. **Verify.** Add the signature check from section 4. Send another test: it should pass. Change one character of
   the secret: it should fail.
5. **Fail on purpose.** Stop the receiver and send a test. Setup shows "Failed". Start it again and retry.
6. **Go live.** Leave it running until the next sync brings new mentions, and read a real `mentions.new` delivery.
7. **Discuss.** What should happen on a `mention.negative`: a chat message, a ticket, an email to the PR lead?

## Troubleshooting

| Setup shows | Likely cause |
|---|---|
| `no answer within 5 seconds` | The receiver is slow or unreachable; answer first, work afterwards |
| `answered 301` or `302` | The address redirects; use the final address |
| `answered 401` or `403` | The receiver wants its own login; allow DXT360 by signature instead |
| `address is on a private network` | The host resolves to an internal address |
| Signature never matches | The body was re-serialised, or the wrong secret is in use |
