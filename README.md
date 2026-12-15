# Traffic Tech Field Log

A browser-based field activity gallery for Traffic Tech. The home page is public; signed-in staff can post, and Level 1 or Level 2 users can manage work updates. Photos and video are grouped into one activity, and the first attachment becomes the gallery tile image. The project uses a root `index.html`, root `form.html`, `style/` for CSS, `scripts/` for JavaScript, and `assets/` for the brand image.

## Start

1. Install Node.js 18 or later on the computer that will host the log, or use the Node.js runtime bundled with the Codex desktop app.
2. Double-click `start.bat`; it locates Node.js, starts the service, and opens the app in your browser. Keep the launcher window open while using the app.
3. Sign in from the opened `http://localhost:3000` page. Opening `index.html` directly or using a static preview extension won't run the local Excel service.

Signing in from the public gallery keeps you on `index.html` and updates the navigation immediately. Choosing **New work update** opens `form.html`; the Manage dropdown links to uploads, user management, task types, projects, and saved locations according to access level. If you opened the page using a local preview on another port (for example, 5500), sign-in is forwarded to the Excel service on port 3000.

For phone access on the same Wi-Fi, run `start-mobile.bat` on the laptop and open `http://nasarudheen-laptop:3000/` (or the laptop IPv4 address if its name does not resolve). Allow Node.js through Windows Firewall on Private networks if prompted. The laptop must stay on for the site to be available. This local starter is HTTP; the requested `https://nasarudheen-laptop:3000/` needs a trusted TLS certificate configured for the laptop name before browsers will accept it.

For convenience, `start-mobile.bat` enables the same network access and prints the connection instructions. Run it on the host computer, then open `http://COMPUTER-IP:3000` on a phone connected to the same Wi-Fi (replace `COMPUTER-IP` with the host's IPv4 address from `ipconfig`). A phone may require HTTPS for GPS access; manual coordinates remain available if device location is blocked.

## Demo accounts

| Username | Password | Access |
| --- | --- | --- |
| user1 | 123456 | Level 1 administrator: upload, edit, delete, categories, reports |
| user2 | 123456 | Level 2 supervisor: post and manage work, categories, and projects |
| user3 | 123456 | Level 3 poster: add work updates only |
| Guest | — | Public gallery: dates, categories, status, and progress; uploader names hidden |

Each login reads the first worksheet in `users.xlsx`, so workbook changes take effect on the next sign-in without restarting the server. The reader uses the `username`, `password`, `Firstname`, `Lastname`, and `Level` columns. Level 1 manages users and all work data; Level 2 manages work data except users; Level 3 can post updates. If Excel has the workbook locked or the columns do not match, the login page reports the workbook error; it does not silently switch to another account list.

## Work form and reports

`Form.xlsx` is the authoritative work-record store. Each activity is a row under the existing `date`, `uploads`, `work status`, and `description` headings; the app adds `project`, `category` (task type), `location`, `latitude`, `longitude`, `progress`, `uploaded by`, `record id`, and `uploaded at` columns. Location names and coordinates are optional. Coordinates can be entered manually or filled from the device GPS; location names can be saved from the upload form or managed on the separate locations page. Mobile uploads offer a camera capture option and file browsing. Multiple attachment paths are stored together in `uploads`; the actual media files are saved in `uploads/`. Level 1 and Level 2 users can manage categories, projects, and locations and edit or delete activities; Level 1 users can also manage accounts on the separate `users.html` page. All signed-in levels can post updates. Guests receive no uploader name in app responses; signed-in users can see uploader names. Close `Form.xlsx` in Excel before saving an upload or edit.

The insights page shows update counts, completion rates, category bars, a status chart, completion by category, and the first available field image in the selected period. Its report defaults to the most recently completed Saturday–Thursday week; choose today, yesterday, this month, last month, or custom dates as needed. Select **Export PDF**, then choose **Save as PDF** in the browser print dialog. Thursday reports are manual in this version.

## Data and limits

Categories are stored in `data/categories.json`; deleted categories are hidden from new uploads in `data/hidden-categories.json` while historical records retain their saved type. Project names, locations, and custom work statuses are stored in `data/projects.json`, `data/locations.json`, and `data/statuses.json`. All three lists also include values found in `Form.xlsx`. Back up `Form.xlsx`, `data/`, and `uploads/` together. Work updates can contain multiple image or video attachments without a fixed file-count limit. Media streams directly to disk with no app-level file-size cap; practical limits depend on available disk space, network reliability, and the hosting computer. Supported formats include JPG, PNG, WebP, GIF, MP4, MOV, WebM, AVI, MKV, MPEG, OGG, AVIF, BMP, TIFF, HEIC, and HEIF. The browser theme choice is saved on that device.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` builds a read-only static snapshot from `Form.xlsx`, `users.xlsx`, and `uploads/` when changes reach the `main` branch. Set the repository's Pages source to **GitHub Actions**. Include the workbooks and media in the repository when you want them reflected in the published site. Static uploads and edits are disabled; make changes through the local editor, then commit and push to publish the refreshed snapshot.

GitHub Pages cannot keep login credentials secret or write back to Excel. The static build includes `users.json` so the login gate can match the reference project's behavior, but that file is public and the gate can be bypassed. Do not use real passwords on a public Pages site; use a private deployment or a server with real authentication if access must be protected. The local app reads the actual Excel workbook and uses HttpOnly session cookies.
