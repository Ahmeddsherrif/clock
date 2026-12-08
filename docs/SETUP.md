# Setup

The clock is a static page. It syncs through **Firebase Realtime Database** (free Spark plan) and nothing else: no server code.
Nothing secret is stored in the code or in the browser (the key is stored in your Firebase database only). The database address and your secret key are passed in the page address:

`https://YOUR_USERNAME.github.io/clock/?db=https://NAME-default-rtdb.europe-west1.firebasedatabase.app&key=YOUR_SECRET_KEY`

Bookmark that address on every device (and use it for Lively). The page reads both values from the address each time and never saves them.

## 1. Create the database

1. Open <https://console.firebase.google.com>, **Create a project** (Analytics not needed).
2. **Build > Realtime Database > Create Database**, pick a nearby location (for Egypt: `europe-west1`), start in **locked mode**.
3. **Data** tab: hover the root, click **+**, name `accessKey`, value = your secret key (letters, digits, `-` and `_` only, at least 8 characters, 20+ recommended). This is your ACCESS_KEY: it stays in Firebase.
4. **Rules** tab: paste this over everything and **Publish**:
   ```json
   {
     "rules": {
       ".read": false,
       ".write": false,
       "clock": {
         "$key": {
           ".read": "$key === root.child('accessKey').val()",
           ".write": "$key === root.child('accessKey').val()",
           "$kind": {
             ".validate": "($kind === 'config' || $kind === 'running' || $kind === 'done' || $kind === 'notes') && newData.hasChildren(['c', 'j', 't']) && newData.child('j').isString() && newData.child('j').val().length < 9000000"
           }
         }
       }
     }
   }
   ```
   `accessKey` itself can never be read or written from a page. A request whose `key` does not equal it is refused by Firebase, so nobody can create folders or read data without the key.
5. Copy the database address from the top of the **Data** tab (`https://NAME-default-rtdb.<region>.firebasedatabase.app`).

## 2. Use the key

Pass the same value as `key=` in the address on every device. To change it, edit `accessKey` in the Data tab and update your bookmarks (your data stays under the old key folder: rename that folder in the Data tab to the new key).

## 3. Publish the page

Push the repository to GitHub, then **Settings > Pages > Deploy from branch > main / root**. Open the address from the top of this file.

## 4. Lively wallpaper

Lively: **+ Add wallpaper**, paste the full address with `?db=...&key=...`, confirm.

## Automatic refresh

When you publish a new version, every open copy reloads itself in a quiet moment. Add `&autorefresh=0` to the address to turn it off for one copy.

## Troubleshooting

- **Local mode**: the address has no `db=` or `key=`, `db` is not a `firebaseio.com` / `firebasedatabase.app` address, or the key is not 8+ letters, digits, `-` or `_`.
- **Offline. Retrying**: read the text in brackets in Settings > Sync & backup. "rules refused access" means the key in the address differs from `accessKey`, or the rules were not published.
- **Key leaked**: change `accessKey` in the Data tab, rename the old `/clock/<old key>` folder to the new key, and update your bookmarks.
- **Free-plan limits**: 100 devices at once, 1 GB stored, about 360 MB downloaded a day. Each change sends the whole document of that kind (throttled while dragging).
