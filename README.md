# Analog Clock

An analog clock with a day planner on its dial: events as arcs, templates and week plans, timers, a stopwatch,
life gauges and unscheduled cards. It runs as a static page and syncs through a small Google Apps Script
web app, with an optional real-time channel (Firebase Realtime Database) that makes devices follow each other within a second.

## Work on it

There is no build step and nothing to install: the browser loads the files in `src/` as they are.

| to                  | do                                                                                     |
|---------------------|----------------------------------------------------------------------------------------|
| preview on this PC  | double-click `serve.bat` (Windows), or serve this folder with any static web server    |
| publish             | commit and push. GitHub Pages serves this folder, and open copies refresh themselves   |
| run the tests       | `node --test` (needs Node.js 20 or newer)                                              |
| run browser tests   | `node --test tools/tests/e2e/*.e2e.mjs` (also needs the `playwright` package and Chrome) |

Opening `index.html` straight from disk does not work: browsers only load script modules from a web server.

## Layout

```
index.html          the page: markup, the list of stylesheets, and the start of src/js/main.js
serve.bat           local preview (Windows)
src/
  js/               the code, one module per file, grouped by feature (main.js starts it)
  styles/           CSS by feature
  server/           Apps Script: Code.gs (device sync)
tools/
  serve.ps1         the web server behind serve.bat
  tests/            unit tests, and browser tests in tests/e2e
docs/               setup guide and architecture notes
.github/            tests that run on GitHub
```

## Documentation

- [Setup and operation](docs/SETUP.md): deploy the sync server, publish the page, real-time sync, Google Calendar, troubleshooting.
- [Architecture](docs/ARCHITECTURE.md): how the parts fit, where to change things, rules to follow, known debt.
