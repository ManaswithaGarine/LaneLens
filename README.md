# LaneLens

LaneLens is a mobile-friendly vehicle speed monitoring workflow built with React,
Express/SQLite, and a FastAPI/OpenCV/YOLO service.

The application has three main pages:

- **Monitor** — starts the real browser camera, detects and tracks vehicles, performs
  calibrated ground-plane speed measurement, compares the speed with the applicable
  configured limit, and creates evidence-backed violation candidates.
- **Challans** — lists real violation records, shows evidence, permits registration-number
  correction and review notes, and accepts or rejects records.
- **Settings** — configures camera name/location, road-specific limits, default limits,
  and detection/OCR thresholds.

Only accepted records generate a **DEMO CHALLAN — NOT A LEGALLY ISSUED TRAFFIC NOTICE**.

## Audit report

The original repository already contained useful foundations:

- A real browser `MediaDevices` camera preview.
- A FastAPI YOLO detector with vehicle classes and IoU tracking.
- Express APIs for cameras, road segments, limits, evidence, video jobs, and review.
- SQLite tables for cameras, calibrations, detections, limits, and violations.
- Browser-compatible RTSP streaming through backend FFmpeg.

The main broken areas were:

- Live detection returned no calibrated speed measurements.
- The browser sent frames without camera/session/calibration state.
- The live endpoint stored detections but never compared limits or created violations.
- The violation review route was registered inside the violations GET handler.
- The app exposed more than three main pages and included static/demo controls.
- The current UI did not provide homography calibration or mobile camera switching.
- The default server config contained a universal `60 km/h` fallback.
- Production frontend API URLs and CORS origins were not configurable.

## Implementation plan completed

1. Preserved the existing SQLite schema and added backward-compatible settings,
   camera-location, live-speed, and duplicate-event fields.
2. Added homography calibration to the Python service and saved active calibration per
   camera in SQLite.
3. Added per-camera/session tracking histories and reliable ground-plane speed
   calculation using known physical distances and frame timestamps.
4. Added live limit lookup by road segment and vehicle category, with a configured
   administrator default as fallback.
5. Added real evidence capture and optional PaddleOCR plate recognition. Low-confidence
   or invalid plates remain `Plate Verification Required`.
6. Added transactional, idempotent acceptance/rejection with a unique demo challan ID.
7. Consolidated the frontend to Monitor, Challans, and Settings.
8. Added mobile rear-camera preference, camera switching, cleanup, permission errors,
   responsive preview, and stationary-camera gating.

## Local run

Requirements:

- Node.js 22 or newer
- Python 3.10 or newer
- A local YOLO weight file at `computer-vision/yolo11n.pt`

Install:

```bash
npm install
python -m pip install -r computer-vision/requirements.txt
```

If `computer-vision/yolo11n.pt` is missing, download the Ultralytics YOLO model:

```bash
cd computer-vision
python -c "from ultralytics import YOLO; YOLO('yolo11n.pt')"
cd ..
```

The CV service verifies the model at startup and reports `modelLoaded` through
`http://127.0.0.1:8000/health`.

Run all three services in one terminal:

```bash
npm run dev
```

Open `http://localhost:5173`. The Vite dev proxy sends `/api` to
`http://localhost:5000`, and the backend sends CV requests to
`http://127.0.0.1:8000`.

## Guided Settings and calibration

The Settings page follows the setup order:

1. Create a camera record.
2. Create a road segment.
3. Add a verified road speed limit.
4. Open Monitor and capture a fixed-camera reference frame.
5. Click the four road points in top-left, top-right, bottom-right, bottom-left order.
6. Enter the actual road width and length measured with a tape or verified markings.
7. Run the independent calibration test.

The calibration module displays the actual captured reference image, selected image
pixel coordinates, a visual quadrilateral, and measured world coordinates. A
calibration is not accepted as valid until the independent test passes. Camera
movement, camera-device changes, or reference-image dimension changes invalidate the
saved calibration and disable speed measurement.

To run services in separate terminals:

```bash
npm run client
npm run server
npm run cv
```

The backend and CV service are both required for live detection and recorded-video
processing. `npm run dev` starts all three.

Useful checks:

```bash
npm test
npm run build
python -m py_compile computer-vision/app.py
```

## Validation status and test records

The **Settings** page includes a persisted validation registry. It separates:

- Code implementation status
- Actual test status (`NOT TESTED`, `PASSED`, or `FAILED`)
- External configuration status (`NOT CONFIGURED`, `CONFIGURED`, `EXTERNALLY UNVERIFIED`, or `VERIFIED`)

Each record contains an exact test procedure and expected result. A PASSED or FAILED
record requires a tester name and evidence reference. The registry does not convert
code compilation or API availability into a real-world pass.

The following categories remain `NOT TESTED` until actual evidence is recorded:

- Android/iPhone rear-camera behavior
- Real vehicle detection and tracking
- Physical homography calibration
- Independently measured speed accuracy
- Camera movement detection under real camera motion
- Real Indian plate OCR
- RTSP/IP camera operation
- Production HTTPS deployment

Camera-movement detection has synthetic automated tests:

```bash
python -m unittest discover -s computer-vision/tests -p 'test_*.py' -v
```

Those tests cover stationary footage, vehicle and pedestrian foreground motion,
lighting changes, moving shadows, small vibration, deliberate shift, and
shift-and-return sequences using generated frames. They are synthetic tests and
do not establish real-camera reliability.

For real recorded-camera validation, record the eight scenarios listed in the
Settings validation registry and retain the source footage, test date, operator,
and observed status/evidence. The real-camera test status remains
`EXTERNALLY UNVERIFIED` until this procedure has actually been performed.

## Recorded-video validation mode

The **Video Validation** page accepts a genuine recorded camera video and sends it
to the FastAPI service frame by frame. It displays playback, frame progress,
camera-movement status, movement timestamps, calibration validity, and whether
speed/challan generation is disabled.

The validation run is separate from live enforcement. It does not create speed
records or challans. A run remains `NOT TESTED` until a video is uploaded and
processing starts.

After processing, the tester can record false-positive observations and download
a JSON report containing:

- Test date
- Video identifier
- Tester name
- Test scenario
- Processed frame count
- Camera-movement status
- Movement timestamps and frames
- False-positive observations
- Calibration validity
- Speed/challan generation gate status
- Explicit limitations

The report is evidence of the uploaded video's observed algorithm behavior only.
It does not prove real-world enforcement accuracy or legal capability.

Government traffic-enforcement integration remains `NOT IMPLEMENTED` and
`NOT CONFIGURED`; LaneLens does not claim legal enforcement capability.

## Required workflow

1. In **Settings**, create a camera with its name/location and select a road segment.
2. Configure a default limit or road/category limit.
3. In **Monitor**, select the camera, confirm it is mounted stationary, and start the
   camera.
4. Capture a calibration frame, select four road-surface corners in order, and enter
   their corresponding real-world X/Y coordinates in metres.
5. Point the camera at moving vehicles. Reliable speed appears only after sufficient
   valid homography measurements.
6. Run the independent calibration test using a reference object over a known distance.
   Speed-based challan generation remains disabled until the test passes.
7. A vehicle above the applicable limit creates a pending violation record with evidence.
8. In **Challans**, visually verify/correct the registration number, add notes, and
   accept or reject.

The system does not create a challan from a simulated reading or an uncalibrated speed.

## Environment variables

| Variable | Used by | Purpose |
| --- | --- | --- |
| `PORT` | Backend | Express port, default `5000` |
| `DB_PATH` | Backend | Persistent SQLite path |
| `CALIBRATION_DATABASE_URL` | Backend | PostgreSQL connection used for versioned camera calibrations |
| `DATABASE_URL` | Backend | Fallback PostgreSQL connection for calibration storage |
| `CALIBRATION_MAX_AGE_DAYS` | Backend | Maximum calibration age, default `30` |
| `LANELENS_STORAGE_DIR` | Backend | Persistent evidence/video storage directory |
| `CV_SERVICE_URL` | Backend | Python CV base URL |
| `CORS_ORIGIN` | Backend | Comma-separated allowed frontend origins |
| `LANELENS_YOLO_MODEL` | CV | YOLO weight path/name |
| `LANELENS_STORAGE_ROOT` | CV | Allowed video storage root |
| `VITE_API_BASE` | Frontend build | Production API base, for example `https://api.example.com/api` |
| `VITE_BACKEND_URL` | Vite dev proxy | Backend origin, default `http://localhost:5000` |
| `FRONTEND_URL` | Backend root | Optional frontend URL shown by the backend root |

`CORS_ORIGIN` may be omitted for local development. In production, set it to the exact
HTTPS frontend origin.

Set `CALIBRATION_DATABASE_URL` to a PostgreSQL database for production calibration
storage. The server creates the `camera_calibrations` table automatically and stores
one active version per camera. If the variable is omitted, local development falls back
to the SQLite `camera_calibrations` table. A PostgreSQL deployment must provide a
persistent database and a database user allowed to create and update this table.

## Deployment

The application must be deployed as three services:

1. **Frontend static site** — build with `npm run build`, deploy `dist/`, and enable
   HTTPS. Set `VITE_API_BASE` at build time.
2. **Node backend** — deploy `server/`, `package.json`, and `package-lock.json`.
   Use a persistent disk for `DB_PATH` and `LANELENS_STORAGE_DIR`. Set
   `CV_SERVICE_URL` to the Python service URL and `CORS_ORIGIN` to the frontend origin.
3. **Python CV service** — deploy `computer-vision/` with Python dependencies and
   model weights. Set `LANELENS_YOLO_MODEL` to the deployed weight path.

Example production values:

```text
VITE_API_BASE=https://api.example.com/api
VITE_BACKEND_URL=http://localhost:5000
CV_SERVICE_URL=https://cv.example.com
CORS_ORIGIN=https://lanelens.example.com
DB_PATH=/persistent/lanelens/monitoring.db
LANELENS_STORAGE_DIR=/persistent/lanelens/storage
LANELENS_YOLO_MODEL=/app/computer-vision/yolo11n.pt
```

Do not deploy the frontend on HTTP. Browser camera access requires HTTPS except on
localhost. A static host that cannot run Node or Python is insufficient for the complete
system; use separate backend and CV services.

The current repository has not been deployed to a hosting provider, so deployment
readiness and provider-specific capabilities remain untested.

## Mobile behavior

- Android Chrome and iPhone Safari use `getUserMedia`.
- Rear camera is preferred with `facingMode: environment`.
- Camera switching is available where the browser exposes multiple devices.
- Preview and controls are responsive.
- Stop releases all video tracks.
- Permission denied, camera unavailable, and unsupported-browser errors are shown.

Actual Android/iPhone camera testing has not been performed in this session.

## Physical testing and remaining limitations

The following are not marked as passed:

- Mobile rear-camera testing on a real Android/iPhone device.
- Actual moving-vehicle tracking and trusted-reference speed comparison.
- Camera motion compensation for handheld/mobile cameras.
- Real RTSP stream testing.
- PaddleOCR plate recognition with real Indian plates.
- Deployed HTTPS/mobile access from a separate device.
- Government traffic-enforcement integration.

For speed-based challans, the camera must be stationary and calibrated. A moving phone
camera is explicitly disabled for speed measurement because this system does not
compensate for camera motion.

The system provides evidence-backed demo review only. It does not issue legal traffic
notices and does not connect to any government system.
