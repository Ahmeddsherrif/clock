# Analog Clock

An analog clock with a day planner on its dial. The page is static (GitHub Pages). It syncs through a small
Google Apps Script REST API that saves to your Drive and copies events to Google Calendar.

```
index.html, src/     the page (no build step, no secrets)
server/              Apps Script REST API, pushed with clasp
clock.bat            setup, push, preview, tests
tools/               tests
docs/                setup details and architecture
```

## The one secret

One key, made once in Apps Script. `setup` prints it as one line, the **API line**:
`https://script.google.com/macros/s/.../exec?key=...`. You paste that line into the **API** field of Desk Wallpaper,
and that is all. This repository holds no key, no address and no CI secret.

## Setup (once)

Install [Git](https://git-scm.com) and [Node.js](https://nodejs.org) (Node only runs Google's upload tool, clasp), create an
empty repository on GitHub, then double-click **`clock.bat`** and choose **1**. It links the GitHub repository, signs you in to
Google, creates the Apps Script project and deploys the web app (access: anyone, set in `server/appsscript.json`).
In the editor that opens: run `setup`, accept the permissions, copy the API line it prints.
On GitHub: **Settings > Pages > Deploy from a branch > main / (root)**. In Desk Wallpaper set **Wallpaper** to
`https://<you>.github.io/<repo>/` and paste the API line into **API**.

## Every day

Edit, then double-click `clock.bat` and choose **2**. That is the git push and the clasp push in one step (the server is only
uploaded when `server/` changed, and keeps the same address). Other menu items: **3** preview the page, **4** run the tests.

| need | do |
|------|----|
| the API line again | run `apiLine` in the Apps Script editor |
| a new key | delete `ACCESS_KEY` in Project Settings > Script Properties, run `setup`, paste the new line |

Without Desk Wallpaper, open `https://<you>.github.io/<repo>/#api=<API line>` (the part after `#` is never sent to any server).
More: [docs/SETUP.md](docs/SETUP.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
