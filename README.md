# ManaCal

An almanac for every season: sports leagues (pro and college), harvests, foraging, fishing, wildlife, sky events and anything else that comes around each year, shown as windows on one year view. Scheduled seasons (sports, events) follow their published calendars. Nature seasons learn from your own log (date, place, habitat, notes), get adjusted for how warm this year is running, and you get an email when a season you follow is about to start.

## Layout

```
manacal/
├── README.md
├── .gitignore
├── api/                         Railway service (Root Directory = /api)
│   ├── package.json
│   ├── .env.example
│   ├── data/seed-species.rcal.json   Starter library (.rcal v0.2 seasonal blocks)
│   ├── src/server.js            Express routes
│   ├── src/engine.js            Pattern engine (pure, tested)
│   ├── src/service.js           Year dashboard builder
│   ├── src/weather.js           Open-Meteo fetch + cache, growing degree days
│   ├── src/alerts.js            Hourly idempotent alert sweep
│   ├── src/auth.js              Magic-link login, signed sessions
│   ├── src/mail.js              Resend
│   ├── src/db.js                MongoDB connection, indexes, seed
│   └── test/engine.test.js
└── docs/                        GitHub Pages site (Source = /docs)
    ├── index.html
    ├── styles.css
    ├── CNAME                    manacal.dtdm.us (GitHub Pages custom domain)
    ├── config.js                API_BASE = https://manacal-api.dtdm.us
    ├── meeus.js                 Equinoxes/solstices (Meeus ch. 27)
    └── app.js
```

## How the prediction works

1. Each find stores day-of-year plus weather from Open-Meteo for its ~10 km cell: daily mean temperature, rain in the prior 7 days, and growing degree days (GDD, base 10 °C) accumulated since Jan 1.
2. Your window = 10th to 90th percentile of your find dates across all years (handles Dec/Jan clusters).
3. This year, with 3+ finds and a home location set: ManaCal projects this year's GDD curve (actual to date, then the average of your reference years) and predicts when it reaches the GDD range at which you found it before.
4. Fewer finds: your window (or the general season) is shifted by how many days ahead or behind this year is running.
5. Alerts fire once per species per year for "soon" (within your lead days) and once for "in season".

## Tests

```
cd api
npm install
npm test
```

## Addresses

- App: https://manacal.dtdm.us (GitHub Pages from /docs, DNS on Cloudflare, proxied CNAME to gitwithitdan.github.io)
- API: https://manacal-api.dtdm.us (Railway custom domain, DNS on Cloudflare)

## Sign-in

- Email link: one-time link, 15-minute expiry, single use. The first link creates the account.
- Google: Sign in with Google (Google Identity Services). The browser gets a Google ID token; `POST /auth/google` verifies its signature, audience (`GOOGLE_CLIENT_ID`), issuer and expiry, and requires a verified email.
  - Same email = same account, whichever way you sign in. The first Google sign-in links that Google account to the email account.
  - One Google account per ManaCal account; a different Google account claiming the same email is refused.
  - Leave `GOOGLE_CLIENT_ID` unset and the Google button stays hidden.
