## Running SkyFlip on Windows

### Prerequisites

Install:

- Python 3.11
- Node.js and npm

### First-time setup

1. Extract the SkyFlip ZIP file.
2. Open the extracted project folder—the one containing both `backend` and `frontend`.
3. Click the folder’s address bar, type `powershell`, and press Enter.

In the PowerShell window, create a Python virtual environment:

```powershell
py -3.11 -m venv .venv
```

Install the backend dependencies:

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Install the frontend dependencies:

```powershell
cd frontend
npm install
cd ..
```

### Starting the application

You need two PowerShell windows: one for the backend and one for the frontend.

**Terminal 1 — backend**

Open PowerShell in the project folder and run:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Wait until you see `Application startup complete`. Leave this window open.

**Terminal 2 — frontend**

Open another PowerShell window in the project folder and run:

```powershell
cd frontend
npm run dev
```

Open the **Local** address displayed in the terminal, usually:

```text
http://localhost:5173
```

Keep both terminals open while using SkyFlip. To stop the application, press `Ctrl + C` in each terminal.

### Using the image viewer

Above the image, use **Image type** to choose **Full frame** or **Target crop**, then click **Load 10 more images**. The counter shows archive search and download progress. The first available image opens while the server works on the rest.

Full images require access to the live archive. If the archive is unavailable, the application will show an error or identify a cached cutout when one is available.

### Observation report history

Use **Batch request history** beside Saved batches to review and reopen requested image batches. Use **Observation report history** beside Report an observation to review reports submitted from this browser, including reports queued while offline. The local backend stores batch records in `.cache/observations.sqlite3` and image files under `.cache`; keep that directory if you want to reopen the images. The browser keeps a batch index and full copies of reports in IndexedDB. Clearing browser site data removes those browser copies. SkyFlip does not currently have user accounts or cross-device report sync, so reports made before browser history was added cannot be identified as yours from the admin-only database.

On Render, the backend uses `SKYFLIP_CACHE_DIR=/data/cache`. Mount a persistent disk at `/data` on the backend service to keep SQLite batch records and cached images across redeploys or restarts. Without a persistent disk, Render's temporary filesystem can erase them; browser history then marks those batches unavailable and offers **Request batch again**. The browser remembers which archive images were requested but does not store their image files. **Request batch again** uses the saved target settings to start a new download, which may select different images. A browser index alone cannot restore image bytes lost from the server.

### Troubleshooting

- **`py` is not recognized:** Reinstall Python and enable the Python launcher, or use the full path to your Python executable to create the virtual environment.
- **`npm` is not recognized:** Install Node.js, close PowerShell, and open a new terminal.
- **Port 8000 or 5173 is already in use:** Stop any older SkyFlip servers and run the startup command again.
- **The page says “Failed to fetch”:** Check that both terminals are still running and that the backend says `Application startup complete`.
- **The browser shows an older version:** Close old SkyFlip servers, open the address printed by the current frontend terminal, and press `Ctrl + Shift + R`.
