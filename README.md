# FieldGo: a mobile app for drivers and field staff

FieldGo is the phone app a logistics company gives its drivers. A driver signs in and sees today's route: the pickups and deliveries assigned to them, in order. They mark each stop picked up, delivered or not delivered, and photograph paperwork such as supplier invoices. The office reads each photo automatically and files it with the right team.

It works without signal. Every update and photo is saved on the phone first and sent when the connection returns, in the order the driver made them, and each is applied exactly once however often the phone has to retry.

Built with **React Native (Expo SDK 58), TypeScript, Expo Router, SQLite on the device, and Zod**. The app talks to the **ClientHub** backend over REST. ClientHub passes status updates to **ShipPulse** (shipment tracking) and document photos to **IntakeFlow** (OCR and AI extraction).

| Route | Offline | Document read by the office |
|---|---|---|
| ![Today's route](docs/screenshots/02-route.png) | ![Two updates saved offline](docs/screenshots/06-offline-finished.png) | ![Invoice read from a photo](docs/screenshots/09-doc-read.png) |

**Demo video (64 s):** [docs/fieldgo-demo.mp4](docs/fieldgo-demo.mp4). The video shows:

1. Sign in.
2. Go offline.
3. Record a pickup and a delivery.
4. Photograph an invoice.
5. Reconnect: everything syncs and the office reads the invoice as $2,462.50.
6. The office dispatches new stops, and the phone gets a notification.

It was recorded on an Android emulator at 2× speed.

## What it does

| | |
|---|---|
| **Sign-in** | Email and password against ClientHub, which returns a 12-hour token for the mobile app only (separate from the website's). The token is kept in the phone's secure storage. Five wrong passwords lock the account for a while, the same rule as the website. When the token runs out the app signs the driver out but **keeps any unsent updates**, and sends them after the next sign-in. |
| **Today's route** | Stops in route order, split into "Next up" and "Finished". The next stop is highlighted. Each stop shows whether its update is on the server yet ("Waiting to sync") or was refused. Pull to refresh. |
| **Stop updates** | Pickups: *Picked up*. Deliveries: *Delivered* (with who received it) or *Couldn't deliver* (with a reason such as "No one home"). Buttons are at least 52 px tall, sized for gloves and a moving van. A double tap records one update, not two. |
| **Document photos** | Take a photo or choose one from the gallery, with an optional note for the office. The app shrinks it to 1600 px JPEG before saving, so uploads stay small on a weak signal. ClientHub sends it to IntakeFlow, which reads the text (OCR) and extracts the type, amount, vendor and team. The driver sees the result under Documents. A blurry or unreadable photo comes back with a plain reason ("Retake it closer, with the page filling the frame"). |
| **Works offline** | Everything is written to SQLite on the phone first. A banner always says where things stand: "Offline · 2 updates saved on this phone", "Syncing…", "All synced · just now". |
| **New stops** | When the office adds stops to the route, the next sync finds them and shows a notification ("9 new stops on your route"). The server also sends push notifications through Expo's push service once the app is built with an EAS project (see [What is not tested](#what-is-not-tested)). |
| **Sign-out** | Warns if anything is still unsent, then removes the route, the queue and the photos from the phone. |

## How sync works

```
 tap "Delivered" ─► SQLite outbox ─► sync engine ──REST──► ClientHub BFF ──► ShipPulse  (status events)
                    (on the phone)    runs on sign-in,       /mobile/v1      └► IntakeFlow (photo OCR + extraction)
                                      every 30 s, when the
                                      network returns and when
                                      the app comes to the front
```

- **Exactly once.** Each update gets an id on the phone (a UUID) when it is made. The server stores its first answer for that id and replays it for any retry (`Idempotent-Replayed: true`). It also passes the id on to ShipPulse as the event id, which ShipPulse ignores if it has seen it. A response lost on a bad connection is safe to retry.
- **In order.** Status updates and photos have separate queues, so a slow photo upload doesn't hold up "Delivered". Within each queue the oldest item goes first, and a failure stops that queue so later items cannot overtake it.
- **The right reaction to each failure:**

  | Failure | What the app does |
  |---|---|
  | No signal or a timeout | Waits and retries: 2 s, 4 s, 8 s, …, up to 5 minutes, with random jitter so a depot full of phones doesn't retry in step. |
  | A server error (5xx) | Waits and retries, as above. |
  | Session ended | Stops, keeps the queue, and asks the driver to sign in again. |
  | Refused by the server | Marks that update as failed with the server's reason and carries on with the rest. For example: the shipment was cancelled, or a delivery event was sent for a pickup. |
- **The screen shows what the driver did.** A stop the driver marked "Delivered" shows as done straight away, while it waits to sync and after the server accepts it, even before ShipPulse's own status catches up.
- **Checks on the server.** The BFF only accepts updates for stops assigned to the signed-in driver, and only the event types that fit the stop. It refuses timestamps more than 5 minutes in the future or more than 7 days old.

The sync engine ([src/core/sync.ts](src/core/sync.ts)) and the local store ([src/core/store.ts](src/core/store.ts)) are plain TypeScript with no React Native imports. That is why they can be tested in Node against a real SQLite database.

## Try it

You need Node 22.13+, the [ClientHub](../clienthub) BFF, and an Android emulator or phone with **Expo Go** installed.

```bash
# 1. The backend (demo data, no other services needed)
cd ../clienthub/bff && npm install && npm run build
node --env-file=.env dist/server.js                # :4000; .env needs BFF_JWT_SECRET and MOBILE_JWT_SECRET (see .env.example)

# 2. The app
cd ../../fieldgo && npm install
adb reverse tcp:4000 tcp:4000                      # emulator or USB phone reaches the BFF at 127.0.0.1:4000
npx expo start --android
```

On a phone over Wi-Fi instead of USB, start the app with the computer's address, then scan the QR code in Expo Go:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 npx expo start
```

**Demo account (fictional data):** `driver@clienthub.example` / `demo-driver`.

To see real OCR on document photos, also run [IntakeFlow](../intakeflow) with its OCR extras on port 8100 and set `DEMO_INTAKEFLOW=live` in `bff/.env`. Without it the BFF still accepts the photo, but marks it "Being checked by the office" with a note that it was not read; it never invents fields.

To act as the office and add stops to the route, call `POST /api/admin/dispatch` as a ClientHub admin with `{ "fieldUserId": "f-marco" }`.

## Quality

```bash
npm test             # 22 tests: sync engine + store (15), and the app against a real ClientHub BFF (7)
npm run typecheck    # strict TypeScript, noUncheckedIndexedAccess, app and tests
npx expo lint
npx expo-doctor      # 20/20 checks pass
```

- **Unit tests** ([test/sync.test.ts](test/sync.test.ts)) run the real store and sync engine on Node's built-in SQLite against a fake server that can drop connections, lose responses, return 5xx, end the session or refuse an update. They cover:
  - backoff timing, including the cap and jitter;
  - order within each queue, and that a stuck photo does not block status updates;
  - exactly-once delivery when a response is lost;
  - keeping the queue through a sign-out caused by an ended session;
  - that a first sync shows no "new stops" alert;
  - that two sync triggers at once make one round of requests.
- **Integration tests** ([test/bff.integration.test.ts](test/bff.integration.test.ts)) start the real ClientHub BFF on a spare port and run the app's API client and sync engine against it. They cover:
  - sign-in, and a session that has ended;
  - an offline period followed by a sync;
  - a replayed update and a wrong event type;
  - uploading the invoice photo from IntakeFlow's test fixtures;
  - an office dispatch that appears as new stops.
- **The BFF's mobile API** has its own 14 tests in ClientHub (`bff/test/field.test.ts`):
  - ownership, replay, clock-skew and age limits;
  - cancelled shipments;
  - upload size and type limits;
  - push notification clean-up;
  - repeated dispatches.
- **On a device:** the whole flow in the video was run on an Android emulator (Pixel 8 Pro, API 37 image) in Expo Go. The screenshots in [docs/screenshots](docs/screenshots) come from that run.

### Measured on the emulator run

| | |
|---|---|
| Status update, phone to BFF to ShipPulse (demo) | 2–4 ms on the server |
| Invoice photo upload including OCR and extraction | 1.3–4.2 s (IntakeFlow's RapidOCR on CPU) |
| Photo size after the app resizes it | 1600 px JPEG at quality 0.8 |
| Invoice read from the photo | Invoice, $2,462.50 USD, matching the printed total |

## What is not tested

These are stated plainly so nothing is over-claimed:

- **Remote push notifications.** The server side is built and unit-tested: it sends to Expo's push service and drops tokens of uninstalled apps. It has not delivered to a real phone, because that needs an EAS project id and a development build. Expo Go on Android has no remote push since SDK 53. In Expo Go the app falls back to a local notification when a sync finds new stops, which is what the video shows.
- **Android notification channel in Expo Go.** Creating the "Route changes" channel was rejected inside Expo Go on the test emulator. The app catches this and posts to the default channel instead. A development build should create the channel normally, but that is not verified.
- **iOS.** The code has no Android-only paths apart from the notification channel, but it has only been run on Android.
- **A shareable Expo QR link** (EAS Update) for clients to open on their own phones needs an Expo account. It has not been published.
- **The camera** itself. The emulator run used "Choose from gallery". "Take photo" uses the same resize-and-save path.

## Notes from testing on the emulator

- In Expo Go, `fetch` (which is `expo/fetch` in this SDK) never connected to the emulator's `10.0.2.2` alias for the host machine, although a shell on the same emulator could. The app therefore defaults to `127.0.0.1:4000` together with `adb reverse`. On a phone over Wi-Fi, `EXPO_PUBLIC_API_URL` points at the computer's LAN address.
- `expo-router`'s `<Link asChild>` dropped a `Pressable`'s function-style `style`, which broke the route cards' layout. The cards now navigate with `router.push`.

## Project layout

```
src/
  app/              screens (Expo Router): login, (tabs)/route|documents|account, task/[id], capture
  core/             no React Native imports, tested in Node
    contracts.ts    Zod schemas mirroring ClientHub's field API
    api.ts          REST client; sorts every failure into offline | retry | auth | rejected
    db.ts           SQLite schema and migrations (PRAGMA user_version)
    store.ts        tasks, outbox and documents; what the screens show
    sync.ts         the sync engine: two ordered queues, backoff, single-flight
  lib/              device glue: SQLite, secure storage, network, camera, notifications, React context
  components/       buttons, pills, banner
test/               unit tests and the BFF integration test
docs/               screenshots and the demo video
```
