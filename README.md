# Analog Clock

An analog clock with a day planner on its dial. The page is static (GitHub Pages). It syncs through a small
Google Apps Script REST API that saves to your Drive and copies events to Google Calendar.

```
index.html, src/     the page (no build step, no secrets)
server/              Apps Script REST API, pushed with clasp
clock.bat            setup, push, preview
docs/                setup details
```

## Documents

| file | what it covers |
|------|----------------|
| [docs/SETUP.md](docs/SETUP.md) | detailed step-by-step setup, daily use, changing the key, removing the calendar, limits, troubleshooting |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | how the page, sync, server and calendar add-on work, and why |
| [docs/FEATURES.md](docs/FEATURES.md) | notes on a few page features (auto refresh, floating events) |

## Short version

1. Install Git and Node.js, create an empty GitHub repository.
2. Turn on the Apps Script API at <https://script.google.com/home/usersettings>.
3. Double-click `clock.bat`, choose **1**. In the editor that opens, run `setup`, accept the permissions, copy the **API line** it prints. That line is your one secret and your login.
4. `clock.bat` > **2** to push; on GitHub enable **Settings > Pages > main / root**.
5. Open `https://<you>.github.io/<repo>/#api=<API line>` on every machine that should share the clock.
