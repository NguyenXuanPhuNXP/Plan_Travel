# PlanTravel Android

Flutter companion app for personal trip execution and opt-in group location sharing. Android 8.0/API 26 or newer. Uses the same Express API and accounts as the web app.

The initial mobile design uses Android Material controls and follows the system light or dark theme. The trip list puts an active trip first. Within a trip, the next stop stands out from the other stops, and the group map stays one tap away.

The home has Home, Explore, Trips, Feed and Profile tabs. The production entry point uses the Express API for location search, AI planning, community posts, business listings and applications, account settings, notifications, and chat. The Explore recommendations use curated destination content and open the prefilled plan editor. Run `flutter run -t tool/design_preview.dart` for the isolated visual sample or `flutter run --dart-define-from-file=.env` for the connected app.

## Run

Install Flutter stable compatible with the SDK constraint in `pubspec.yaml`, Android SDK, and Java. From this directory:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
flutter pub get
flutter run --dart-define-from-file=.env
```

`10.0.2.2` reaches the development computer from the Android emulator. Debug runs launched without Dart defines use `http://10.0.2.2:5000/api` and OpenStreetMap. Use the command above to load custom settings. For a physical phone use the computer's LAN address and allow the API port through its firewall. HTTP is enabled only in Android debug builds. Release requires an HTTPS API and your own signing key; no release signing secrets are checked in.

For native Google sign-in, register Android package `vn.plantravel.plantravel_mobile` and its signing certificate in Google Cloud. Set `GOOGLE_SERVER_CLIENT_ID` in `.env` to your Web/server OAuth client ID:

```powershell
flutter run --dart-define-from-file=.env
flutter build apk --release --dart-define-from-file=.env
```

Backend configuration: `GOOGLE_MOBILE_SERVER_CLIENT_ID` must match `GOOGLE_SERVER_CLIENT_ID`; `GOOGLE_MOBILE_CLIENT_IDS` lists the allowed token authorized-party (`azp`) client IDs for your registered Android/server clients. The server verifies audience, presenter, issuer, signature, expiry and verified email. Password sign-in works independently. If the map key is omitted, the development map uses OpenStreetMap tiles with attribution; configure the existing Geoapify provider for deployment.

Configuration lives in `mobile/.env` (ignored by Git); `mobile/.env.example` lists all supported values. Flutter reads this file at run/build time, so restart or rebuild after edits. It is not bundled as a raw asset. Only put client configuration here: compiled client values can be extracted from the app; server secrets stay in `backend/.env`. Fixed asset paths and editorial source/credit links remain with their content.

## What is implemented

- Password registration/sign-in and native Google sign-in; credentials stored with Flutter Secure Storage. Concurrent 401 responses share one refresh, and account changes cannot be overwritten by an older refresh.
- Paginated trip list, basic manual plan creation/editing (name, destination, custom stops), and viewing existing web plans. Editing preserves fields not exposed in the basic editor.
- Generate and save itineraries from the AI planner. The app labels server responses that use rule-based scheduling.
- Browse the community feed, publish a saved plan, copy it to your trips, comment and rate.
- Browse tourism businesses, verify a visit using GPS, leave a review, and submit a new business application with supporting files.
- Edit profile information and notification preferences, change your password, respond to friend requests, and send direct and group messages. Pull to refresh or use the conversation refresh button to load new messages.
- Start a personal execution, follow the snapshotted stops, mark arrival/completion/skip, and finish. Progress is committed only after server acknowledgement.
- Group map with the latest shared location, capture time, accuracy and a stale label after two minutes. Group positions refresh every 15 seconds only while the execution screen is visible.
- Opt-in native Android foreground location service, started from the visible app, with a persistent notification and **Dừng chia sẻ** action. It requests new GPS/network fixes and attempts upload every 30 seconds when a fresh sample exists. It holds only the latest sample in memory and a scoped 24-hour upload capability, not account access/refresh tokens.
- Leaving the execution screen or locking the phone keeps the service running. Stop, finish and logout clear the sharing session; the server also cancels a removed member's active execution and rejects its uploads. Expired/revoked capabilities stop the service.

## Limits and recovery

- This version does not restart location tracking after force-stop, process death or reboot. Open the app and explicitly enable sharing again. OEM battery restrictions and network outages can delay updates; timestamps, not an assumed live indicator, show freshness. If GPS is denied, manual execution still works.
- No route history, automatic arrival detection, offline progress queue, iOS client, or push reminders. Only the newest location is retained; samples older than two minutes are rejected on upload and older than 24 hours are hidden and periodically purged.
- If the service is stopped while offline, remote revocation cannot be immediate; other members see the last sample become stale. Reconnect and turn sharing off in the app. A token naturally expires after 24 hours.
- A trip execution is one per person/plan, with one active trip per person. The MVP does not reopen completed trips. Source-plan edits do not alter an execution snapshot.

## Test without changing your local data

From `backend/`, run:

```powershell
node src/scripts/testMobile.js --serve
```

This creates a random `plantravel_mobile_test_*` database, deploys migrations, runs API integration checks, seeds demo accounts, and serves port 5011. Stop it with Ctrl+C to close the server and drop that temporary database. Use a local MySQL account allowed to create/drop databases.

```powershell
flutter run --dart-define-from-file=.env --dart-define=API_BASE_URL=http://10.0.2.2:5011/api
flutter analyze
flutter test
flutter build apk --debug --dart-define-from-file=.env
```

The test preview uses demo traveler `an.nguyen.traveler@gmail.com` / `travel123456`, and `linh.le.wanderlust@gmail.com` / `travel123456`. Do not use these demo credentials in deployment.

Backend regression command: `node src/scripts/testMobile.js --regression`. It always creates and deletes its own test database; it never applies migrations to the configured application database.

API contract: [mobile-openapi.json](../backend/docs/mobile-openapi.json), also served at `/api/mobile/openapi.json`. Rollout notes: [mobile-api.md](../backend/docs/mobile-api.md).

## Device acceptance checklist

Use two Android phones/accounts in one group. Confirm independent stop progress, opt-in location visibility, screen-off uploads, notification stop, finish cleanup, removed-member rejection, airplane-mode recovery, GPS/permission revocation and force-stop recovery. Emulator/build checks do not establish battery/OEM behavior on physical phones.
