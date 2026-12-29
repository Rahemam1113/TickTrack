# TickTrack

**Small ticks, big progress.** A mobile-first daily activity tracker that keeps its data on the device.

## Run it

You can open `index.html` for a quick look, but service workers and installation need a secure origin. For local development, run:

```sh
python3 -m http.server 4173
```

Then open `http://localhost:4173`. The app is plain HTML, CSS, and JavaScript; it has no build step or server-side code.

The tracker starts on **January 1, 2027**. Before then, the Today screen shows a setup message and you can edit the sample activities. Check-ins begin on the start date.

## Put it online

1. Create a GitHub repository and add the files in this folder.
2. In the repository settings, open **Pages**, choose **Deploy from a branch**, and select the branch and folder containing `index.html`.
3. Open the HTTPS Pages address on your phone. Use the browser’s **Add to Home Screen** or **Install app** command.

Any static host that serves HTTPS works. Keep the manifest, service worker, JavaScript, icons, and `vendor/chart.umd.min.js` at their current relative paths. The service worker caches these assets, including Chart.js, for offline use. Chart.js is loaded into the page the first time Insights opens.

Data is stored in this browser’s local storage. It does not sync between devices or browsers. Use **Activities → Export backup** before moving devices; importing a backup asks before replacing the data already on the device.

## Checks

Run the focused checks with:

```sh
node tests/calculation.test.js
node tests/pwa-assets.test.js
```

The calculation fixture is separate from first-use data and exercises a full year, month and year boundaries, skipped days, streak behavior, archived activities, and edit snapshots.
