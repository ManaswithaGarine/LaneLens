import os
import tempfile
import base64
import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

app = FastAPI(title="LaneLens Computer Vision Service")

MODEL_NAME = os.getenv("LANELENS_YOLO_MODEL", "yolo11n.pt")
model = None
ocr_model = None
track_states = {}
camera_motion_states = {}


def iou(first, second):
    x1 = max(first[0], second[0])
    y1 = max(first[1], second[1])
    x2 = min(first[2], second[2])
    y2 = min(first[3], second[3])
    intersection = max(0, x2 - x1) * max(0, y2 - y1)
    first_area = max(0, first[2] - first[0]) * max(0, first[3] - first[1])
    second_area = max(0, second[2] - second[0]) * max(0, second[3] - second[1])
    union = first_area + second_area - intersection
    return intersection / union if union else 0


def get_track_state(session_key):
    if session_key not in track_states:
        track_states[session_key] = {
            "next_id": 1,
            "tracks": {},
            "history": {},
            "track_last_seen": {},
            "frame_number": 0,
        }
    return track_states[session_key]


def get_camera_motion_state(session_key):
    if session_key not in camera_motion_states:
        camera_motion_states[session_key] = {
            "previous_frame": None,
            "movement_streak": 0,
            "stable_streak": 0,
        }
    return camera_motion_states[session_key]


def assign_tracking_ids(boxes, session_key="default", reset=False):
    track_state = get_track_state(session_key)
    if reset:
        track_state["next_id"] = 1
        track_state["tracks"] = {}
        track_state["history"] = {}
        track_state["track_last_seen"] = {}
        track_state["frame_number"] = 0

    tracked = []
    matched_track_ids = set()
    track_state["frame_number"] += 1
    current_frame = track_state["frame_number"]
    for box_data in boxes:
        box = box_data["bbox"]
        best_id = None
        best_score = 0.0
        for track_id, previous_box in track_state["tracks"].items():
            if track_id in matched_track_ids:
                continue
            overlap = iou(box, previous_box)
            current_center = (
                (box[0] + box[2]) / 2,
                (box[1] + box[3]) / 2,
            )
            previous_center = (
                (previous_box[0] + previous_box[2]) / 2,
                (previous_box[1] + previous_box[3]) / 2,
            )
            center_distance = float(np.linalg.norm(
                np.asarray(current_center) - np.asarray(previous_center)
            ))
            current_width = max(1.0, box[2] - box[0])
            previous_width = max(1.0, previous_box[2] - previous_box[0])
            current_height = max(1.0, box[3] - box[1])
            previous_height = max(1.0, previous_box[3] - previous_box[1])
            scale_ratio = min(
                current_width / previous_width,
                previous_width / current_width,
                current_height / previous_height,
                previous_height / current_height,
            )
            max_distance = max(
                current_width,
                previous_width,
                current_height,
                previous_height,
            ) * 1.8
            distance_match = (
                center_distance <= max_distance and
                scale_ratio >= 0.45
            )
            score = overlap
            if distance_match:
                score = max(score, 0.25 + (1 - center_distance / max_distance) * 0.35)
            if score > best_score and (overlap >= 0.2 or distance_match):
                best_score = score
                best_id = track_id
        if best_id is None:
            best_id = track_state["next_id"]
            track_state["next_id"] += 1
        matched_track_ids.add(best_id)
        track_state["tracks"][best_id] = box
        track_state["track_last_seen"][best_id] = current_frame
        tracked.append({**box_data, "trackingId": int(best_id)})

    expired = [
        track_id
        for track_id in track_state["tracks"]
        if track_id not in matched_track_ids
        and current_frame - track_state["track_last_seen"].get(track_id, current_frame) > 10
    ]
    for track_id in expired:
        del track_state["tracks"][track_id]
        track_state["track_last_seen"].pop(track_id, None)
    return tracked


def parse_timestamp(value):
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except ValueError:
            pass
    return time.time()


def detect_camera_movement(session_key, frame, foreground_boxes=None):
    state = get_camera_motion_state(session_key)
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, (320, 180), interpolation=cv2.INTER_AREA)
    gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    previous = state["previous_frame"]
    state["previous_frame"] = gray

    def result(status, detected, translation=None, rotation=None, scale=None, inliers=0):
        return {
            "status": status,
            "detected": detected,
            "translationPixels": round(translation, 3) if translation is not None else None,
            "rotationDegrees": round(rotation, 3) if rotation is not None else None,
            "scaleChange": round(scale, 3) if scale is not None else None,
            "inlierCount": int(inliers),
        }

    if previous is None:
        state["movement_streak"] = 0
        state["stable_streak"] = 0
        return result("INSUFFICIENT DATA", None)

    mask = np.full(gray.shape, 255, dtype=np.uint8)
    for box in foreground_boxes or []:
        x1, y1, x2, y2 = box
        width = max(1.0, x2 - x1)
        height = max(1.0, y2 - y1)
        scale_x = gray.shape[1] / max(1.0, frame.shape[1])
        scale_y = gray.shape[0] / max(1.0, frame.shape[0])
        margin_x = width * scale_x * 0.08
        margin_y = height * scale_y * 0.08
        left = max(0, int((x1 * scale_x) - margin_x))
        top = max(0, int((y1 * scale_y) - margin_y))
        right = min(gray.shape[1], int((x2 * scale_x) + margin_x))
        bottom = min(gray.shape[0], int((y2 * scale_y) + margin_y))
        cv2.rectangle(mask, (left, top), (right, bottom), 0, thickness=-1)

    previous_points = cv2.goodFeaturesToTrack(
        previous,
        maxCorners=220,
        qualityLevel=0.01,
        minDistance=7,
        blockSize=7,
        mask=mask,
    )
    if previous_points is None:
        state["movement_streak"] = 0
        state["stable_streak"] = 0
        return result("INSUFFICIENT DATA", None)

    current_points, status, errors = cv2.calcOpticalFlowPyrLK(
        previous,
        gray,
        previous_points,
        None,
        winSize=(21, 21),
        maxLevel=3,
        criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01),
    )
    if current_points is None or status is None:
        state["movement_streak"] = 0
        state["stable_streak"] = 0
        return result("INSUFFICIENT DATA", None)

    valid = status.ravel() == 1
    if errors is not None:
        valid &= errors.ravel() < 25
    previous_valid = previous_points.reshape(-1, 2)[valid]
    current_valid = current_points.reshape(-1, 2)[valid]
    if len(previous_valid) < 12:
        state["movement_streak"] = 0
        state["stable_streak"] = 0
        return result("INSUFFICIENT DATA", None, inliers=len(previous_valid))

    affine, inliers = cv2.estimateAffinePartial2D(
        previous_valid,
        current_valid,
        method=cv2.RANSAC,
        ransacReprojThreshold=1.8,
        maxIters=1200,
        confidence=0.995,
        refineIters=10,
    )
    inlier_count = int(inliers.sum()) if inliers is not None else 0
    inlier_ratio = inlier_count / max(1, len(previous_valid))
    if affine is None or inlier_count < 12 or inlier_ratio < 0.55:
        state["movement_streak"] = 0
        state["stable_streak"] = 0
        return result("INSUFFICIENT DATA", None, inliers=inlier_count)

    translation = float(np.linalg.norm(affine[:, 2]))
    rotation = float(np.degrees(np.arctan2(affine[1, 0], affine[0, 0])))
    scale = float(np.sqrt(affine[0, 0] ** 2 + affine[1, 0] ** 2))
    scale_change = abs(scale - 1.0)
    movement_candidate = (
        translation > 2.0 or abs(rotation) > 1.0 or scale_change > 0.05
    )

    if movement_candidate:
        state["movement_streak"] += 1
        state["stable_streak"] = 0
        if state["movement_streak"] >= 2:
            return result(
                "MOVEMENT DETECTED",
                True,
                translation,
                rotation,
                scale_change,
                inlier_count,
            )
        return result(
            "MOTION UNCONFIRMED",
            None,
            translation,
            rotation,
            scale_change,
            inlier_count,
        )

    state["movement_streak"] = 0
    state["stable_streak"] += 1
    return result(
        "STABLE",
        False,
        translation,
        rotation,
        scale_change,
        inlier_count,
    )


def validate_quadrilateral(points, label, maximum_dimension=1000.0):
    array = np.asarray(points, dtype=np.float64)
    if array.shape != (4, 2) or np.any(~np.isfinite(array)):
        raise HTTPException(
            status_code=400,
            detail=f"{label} must contain exactly four finite 2D points.",
        )
    if len(np.unique(array, axis=0)) != 4:
        raise HTTPException(status_code=400, detail=f"{label} contains duplicate points.")
    contour = array.reshape((-1, 1, 2)).astype(np.float32)
    area = abs(float(cv2.contourArea(contour)))
    if area < 1e-6:
        raise HTTPException(status_code=422, detail=f"{label} is degenerate.")
    if not cv2.isContourConvex(contour):
        raise HTTPException(
            status_code=422,
            detail=f"{label} is not a valid convex quadrilateral.",
        )
    if np.max(np.ptp(array, axis=0)) > maximum_dimension:
        raise HTTPException(
            status_code=422,
            detail=f"{label} contains unreasonable dimensions.",
        )
    return array


def transform_ground_point(point, homography):
    if homography is None:
        return None
    matrix = np.asarray(homography, dtype=np.float32)
    if matrix.shape != (3, 3):
        return None
    transformed = cv2.perspectiveTransform(
        np.asarray([[[point[0], point[1]]]], dtype=np.float32),
        matrix,
    )
    return transformed[0][0].tolist()


def measure_speed(
    session_key,
    tracking_id,
    bbox,
    timestamp,
    homography,
    camera_stable,
):
    if not camera_stable or homography is None:
        return None
    state = get_track_state(session_key)
    ground_point = transform_ground_point(
        ((bbox[0] + bbox[2]) / 2, bbox[3]),
        homography,
    )
    if ground_point is None:
        return None
    history = state["history"].setdefault(int(tracking_id), [])
    history.append((parse_timestamp(timestamp), ground_point))
    history[:] = history[-20:]
    if len(history) < 5:
        return None

    first_time, first_point = history[0]
    last_time, last_point = history[-1]
    elapsed = last_time - first_time
    distance = float(np.linalg.norm(np.asarray(last_point) - np.asarray(first_point)))
    if elapsed < 0.5 or distance < 1.0:
        return None

    segment_speeds = []
    for (first_timestamp, first), (second_timestamp, second) in zip(history, history[1:]):
        segment_time = second_timestamp - first_timestamp
        if segment_time <= 0:
            continue
        segment_distance = float(np.linalg.norm(np.asarray(second) - np.asarray(first)))
        segment_speeds.append((segment_distance / segment_time) * 3.6)
    if len(segment_speeds) < 4:
        return None
    median_speed = float(np.median(segment_speeds))
    variation = float(np.std(segment_speeds) / max(median_speed, 0.01))
    if median_speed <= 0 or median_speed > 350 or variation > 0.25:
        return None

    confidence = min(
        0.99,
        0.45 + (min(len(history), 10) / 10 * 0.35) + (0.20 * (1 - variation)),
    )
    return {
        "trackingId": int(tracking_id),
        "speedKmh": round(median_speed, 1),
        "confidence": round(confidence, 3),
        "reliable": True,
        "distanceMetres": round(distance, 2),
        "elapsedSeconds": round(elapsed, 2),
        "measurementMethod": "Homography ground-plane displacement",
    }


def crop_to_base64(frame, bbox, margin=0.0):
    height, width = frame.shape[:2]
    x1 = max(0, int(bbox[0] - (bbox[2] - bbox[0]) * margin))
    y1 = max(0, int(bbox[1] - (bbox[3] - bbox[1]) * margin))
    x2 = min(width, int(bbox[2] + (bbox[2] - bbox[0]) * margin))
    y2 = min(height, int(bbox[3] + (bbox[3] - bbox[1]) * margin))
    crop = frame[y1:y2, x1:x2]
    if crop.size == 0:
        return None
    success, encoded = cv2.imencode(".jpg", crop)
    if not success:
        return None
    return "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")


def normalize_registration(value):
    return re.sub(r"[^A-Z0-9]", "", str(value).upper())


def recognize_plate(frame, bbox):
    global ocr_model
    try:
        if ocr_model is None:
            from paddleocr import PaddleOCR

            ocr_model = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
        height, width = frame.shape[:2]
        x1 = max(0, int(bbox[0]))
        y1 = max(0, int(bbox[1]))
        x2 = min(width, int(bbox[2]))
        y2 = min(height, int(bbox[3]))
        vehicle_crop = frame[y1:y2, x1:x2]
        if vehicle_crop.size == 0:
            return None
        result = ocr_model.ocr(vehicle_crop, cls=True)
        if not result:
            return None

        best = None
        for line in result:
            if not line:
                continue
            for item in line:
                if len(item) < 2:
                    continue
                points, (text, score) = item
                normalized = normalize_registration(text)
                if not re.fullmatch(r"[A-Z]{2}[0-9]{2}[A-Z]{1,2}[0-9]{4}", normalized):
                    continue
                confidence = float(score)
                if best is None or confidence > best["confidence"]:
                    plate_points = np.asarray(points, dtype=np.int32)
                    x_min = max(0, int(plate_points[:, 0].min()))
                    y_min = max(0, int(plate_points[:, 1].min()))
                    x_max = min(vehicle_crop.shape[1], int(plate_points[:, 0].max()))
                    y_max = min(vehicle_crop.shape[0], int(plate_points[:, 1].max()))
                    plate_crop = vehicle_crop[y_min:y_max, x_min:x_max]
                    success, encoded = cv2.imencode(".jpg", plate_crop)
                    best = {
                        "registrationNumber": normalized,
                        "confidence": round(confidence, 3),
                        "plateCrop": (
                            "data:image/jpeg;base64,"
                            + base64.b64encode(encoded.tobytes()).decode("ascii")
                        ) if success else None,
                    }
        return best
    except Exception:
        return None


class ProcessFileRequest(BaseModel):
    videoPath: str
    cameraId: Optional[int] = None
    confidence: float = 0.25
    outputPath: Optional[str] = None


class ValidateMotionFileRequest(BaseModel):
    videoPath: str
    cameraId: Optional[int] = None
    videoIdentifier: str


class DetectFrameRequest(BaseModel):
    image: str
    cameraId: Optional[int] = None
    cameraLabel: str = "Browser webcam"
    confidence: float = 0.25
    timestamp: Optional[str] = None
    sessionId: Optional[str] = None
    cameraStable: bool = False
    calibration: Optional[list] = None


class CalibrateRequest(BaseModel):
    imagePoints: list
    worldPoints: list
    imageWidth: Optional[int] = None
    imageHeight: Optional[int] = None


class TestCalibrationRequest(BaseModel):
    homography: list
    testPoints: list
    referenceDistanceMetres: float
    referenceElapsedSeconds: float


@app.on_event("startup")
def load_model() -> None:
    global model
    try:
        from ultralytics import YOLO

        model_path = Path(MODEL_NAME)
        if not model_path.exists() and "/" not in MODEL_NAME:
            model_path = Path(__file__).resolve().parent / MODEL_NAME
        model = YOLO(str(model_path))
    except Exception as exc:
        model = None
        app.state.model_error = str(exc)


@app.get("/health")
def health():
    if model is None:
        return {
            "status": "degraded",
            "modelLoaded": False,
            "detail": getattr(app.state, "model_error", "YOLO model not loaded"),
        }
    return {"status": "ok", "modelLoaded": True, "model": MODEL_NAME}


@app.post("/calibrate")
def calibrate(request: CalibrateRequest):
    try:
        image_points = validate_quadrilateral(
            request.imagePoints,
            "Image quadrilateral",
            maximum_dimension=max(request.imageWidth or 10000, request.imageHeight or 10000),
        )
        world_points = validate_quadrilateral(
            request.worldPoints,
            "World quadrilateral",
            maximum_dimension=1000.0,
        )
        homography, mask = cv2.findHomography(
            image_points,
            world_points,
            method=cv2.RANSAC,
            ransacReprojThreshold=3.0,
        )
        if homography is None or mask is None or int(mask.sum()) < 4:
            raise HTTPException(
                status_code=422,
                detail="Calibration points did not produce a valid homography.",
            )
        projected = cv2.perspectiveTransform(
            image_points.reshape((-1, 1, 2)).astype(np.float32),
            homography,
        ).reshape((-1, 2))
        mean_error = float(np.linalg.norm(projected - world_points, axis=1).mean())
        if mean_error > 0.25:
            raise HTTPException(
                status_code=422,
                detail="Calibration points do not produce a sufficiently accurate homography.",
            )
        return {
            "homography": homography.tolist(),
            "inlierCount": int(mask.sum()),
            "meanReprojectionErrorMetres": round(mean_error, 4),
            "status": "CALIBRATED",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid calibration: {exc}") from exc


@app.post("/test-calibration")
def test_calibration(request: TestCalibrationRequest):
    try:
        homography = np.asarray(request.homography, dtype=np.float64)
        test_points = np.asarray(request.testPoints, dtype=np.float64)
        if test_points.shape != (2, 2) or np.any(~np.isfinite(test_points)):
            raise HTTPException(status_code=400, detail="Two finite test points are required.")
        if np.linalg.norm(test_points[1] - test_points[0]) < 1e-6:
            raise HTTPException(status_code=422, detail="Test points are identical.")
        if homography.shape != (3, 3) or np.any(~np.isfinite(homography)):
            raise HTTPException(status_code=400, detail="Invalid homography.")
        if request.referenceDistanceMetres <= 0 or request.referenceElapsedSeconds <= 0:
            raise HTTPException(
                status_code=400,
                detail="Reference distance and elapsed time must be positive.",
            )
        first = transform_ground_point(request.testPoints[0], homography)
        second = transform_ground_point(request.testPoints[1], homography)
        if first is None or second is None:
            raise HTTPException(status_code=422, detail="Test points could not be transformed.")
        transformed_distance = float(np.linalg.norm(np.asarray(second) - np.asarray(first)))
        estimated_speed = (
            transformed_distance / request.referenceElapsedSeconds
        ) * 3.6
        reference_speed = (
            request.referenceDistanceMetres / request.referenceElapsedSeconds
        ) * 3.6
        error_percent = abs(estimated_speed - reference_speed) / max(reference_speed, 0.01) * 100
        passed = error_percent <= 10.0
        failure_reason = None
        if not passed:
            failure_reason = (
                f"Relative error {error_percent:.2f}% exceeds the 10% tolerance."
            )
        return {
            "estimatedSpeedKmh": round(estimated_speed, 2),
            "referenceSpeedKmh": round(reference_speed, 2),
            "errorPercent": round(error_percent, 2),
            "passed": passed,
            "status": "PASS" if passed else "FAIL",
            "failureReason": failure_reason,
            "transformedDistanceMetres": round(transformed_distance, 3),
            "referenceDistanceMetres": request.referenceDistanceMetres,
            "referenceElapsedSeconds": request.referenceElapsedSeconds,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid calibration test: {exc}") from exc


@app.post("/detect-frame")
def detect_frame(request: DetectFrameRequest):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="YOLO model is not available.",
        )

    try:
        encoded = request.image
        if "," in encoded:
            encoded = encoded.split(",", 1)[1]
        frame = cv2.imdecode(
            np.frombuffer(base64.b64decode(encoded), dtype=np.uint8),
            cv2.IMREAD_COLOR,
        )
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image frame.")
    if frame is None:
        raise HTTPException(status_code=400, detail="The image frame could not be decoded.")

    session_key = f"{request.cameraId or 'browser'}:{request.sessionId or 'default'}"
    results = model.predict(
        frame,
        conf=max(0.05, min(request.confidence, 0.95)),
        classes=[2, 3, 5, 7],
        verbose=False,
    )
    detections = []
    speed_measurements = []
    frame_boxes = []
    for result in results:
        boxes = result.boxes
        if boxes is None:
            continue
        names = result.names
        for index, (box, confidence_score) in enumerate(
            zip(boxes.xyxy.tolist(), boxes.conf.tolist())
        ):
            cls_id = (
                int(boxes.cls[index].item())
                if boxes.cls is not None and index < len(boxes.cls)
                else -1
            )
            frame_boxes.append({
                "vehicleCategory": names.get(cls_id, str(cls_id)),
                "confidence": round(float(confidence_score), 4),
                "bbox": [round(float(value), 2) for value in box],
            })

    camera_motion = detect_camera_movement(
        session_key,
        frame,
        foreground_boxes=[item["bbox"] for item in frame_boxes],
    )
    camera_stable_for_measurement = (
        request.cameraStable and camera_motion["status"] == "STABLE"
    )
    tracked = assign_tracking_ids(frame_boxes, session_key=session_key)
    for detection in tracked:
        measurement = measure_speed(
            session_key,
            detection["trackingId"],
            detection["bbox"],
            request.timestamp,
            request.calibration,
            camera_stable_for_measurement,
        )
        if measurement:
            speed_measurements.append(measurement)
        detection["vehicleCrop"] = crop_to_base64(frame, detection["bbox"], margin=0.08)
        detection["ocr"] = (
            recognize_plate(frame, detection["bbox"])
            if measurement
            else None
        )
        detections.append(detection)

    return {
        "cameraId": request.cameraId,
        "cameraLabel": request.cameraLabel,
        "frameWidth": int(frame.shape[1]),
        "frameHeight": int(frame.shape[0]),
        "detections": detections,
        "speedMeasurements": speed_measurements,
        "calibrated": request.calibration is not None,
        "cameraMotion": camera_motion,
        "cameraMotionStatus": camera_motion["status"],
        "cameraMovementDetected": camera_motion["detected"],
    }


@app.post("/validate-motion-file")
def validate_motion_file(request: ValidateMotionFileRequest):
    video_path = Path(request.videoPath).resolve()
    storage_root = os.getenv("LANELENS_STORAGE_ROOT")
    if storage_root:
        allowed_root = Path(storage_root).resolve()
        if allowed_root not in video_path.parents:
            raise HTTPException(
                status_code=403,
                detail="Video path is outside the configured storage root.",
            )
    if not video_path.is_file():
        raise HTTPException(status_code=404, detail="Video file was not found.")

    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise HTTPException(status_code=422, detail="The uploaded file could not be opened.")
    fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    frame_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    if fps <= 0 or frame_count <= 0 or frame_width <= 0 or frame_height <= 0:
        capture.release()
        raise HTTPException(
            status_code=422,
            detail="Video metadata is incomplete (fps, frame count, width, or height).",
        )

    session_key = f"validation:{request.cameraId or 'unassociated'}:{request.videoIdentifier}"
    camera_motion_states[session_key] = {
        "previous_frame": None,
        "movement_streak": 0,
        "stable_streak": 0,
    }

    def stream():
        processed_frames = 0
        movement_timestamps = []
        movement_frames = []
        final_status = "NOT TESTED"
        movement_detected = False
        try:
            frame_number = 0
            while True:
                success, frame = capture.read()
                if not success:
                    break
                foreground_boxes = []
                if model is not None:
                    result = model.predict(
                        source=frame,
                        conf=0.25,
                        classes=[2, 3, 5, 7],
                        verbose=False,
                    )[0]
                    if result.boxes is not None:
                        for box in result.boxes.xyxy.tolist():
                            foreground_boxes.append([
                                round(float(value), 2) for value in box
                            ])
                motion = detect_camera_movement(
                    session_key,
                    frame,
                    foreground_boxes=foreground_boxes,
                )
                processed_frames += 1
                timestamp_seconds = (
                    frame_number / fps if fps > 0 else frame_number
                )
                if motion["status"] == "MOVEMENT DETECTED":
                    movement_detected = True
                    movement_timestamps.append(round(timestamp_seconds, 3))
                    movement_frames.append(frame_number)
                final_status = (
                    "CAMERA MOVEMENT DETECTED"
                    if movement_detected
                    else motion["status"]
                )
                progress = (
                    min(99, round(processed_frames / max(1, frame_count) * 100, 1))
                    if frame_count > 0
                    else 0
                )
                yield json.dumps({
                    "type": "progress",
                    "frameNumber": frame_number,
                    "timestampSeconds": round(timestamp_seconds, 3),
                    "cameraMotionStatus": motion["status"],
                    "movementDetected": motion["detected"],
                    "progress": progress,
                    "processedFrames": processed_frames,
                }) + "\n"
                frame_number += 1

            if processed_frames == 0:
                raise RuntimeError("No frames could be decoded from the uploaded video.")

            yield json.dumps({
                "type": "final",
                "status": final_status,
                "movementDetected": movement_detected,
                "movementTimestamps": movement_timestamps,
                "movementFrames": movement_frames,
                "processedFrames": processed_frames,
                "frameCount": processed_frames,
                "fps": round(fps, 3),
                "frameWidth": frame_width,
                "frameHeight": frame_height,
                "progress": 100,
            }) + "\n"
        except Exception as exc:
            yield json.dumps({
                "type": "error",
                "detail": str(exc),
            }) + "\n"
        finally:
            capture.release()

    return StreamingResponse(
        stream(),
        media_type="application/x-ndjson",
        headers={"X-Content-Type-Options": "nosniff"},
    )


@app.post("/process")
async def process_video(
    file: UploadFile = File(...),
    confidence: float = 0.25,
    camera_id: Optional[int] = None,
):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="YOLO model is not available. Configure LANELENS_YOLO_MODEL before processing.",
        )
    if file.content_type not in {
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "video/x-m4v",
    }:
        raise HTTPException(status_code=415, detail="Unsupported or non-video upload.")

    suffix = Path(file.filename or "").suffix.lower() or ".mp4"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temporary:
        temporary.write(await file.read())
        video_path = temporary.name

    try:
        capture = cv2.VideoCapture(video_path)
        if not capture.isOpened():
            raise HTTPException(status_code=422, detail="The uploaded file could not be opened as video.")

        fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
        frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        frame_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        capture.release()

        assign_tracking_ids([], session_key="file", reset=True)
        results = model.predict(
            source=video_path,
            conf=max(0.05, min(confidence, 0.95)),
            classes=[2, 3, 5, 7],
            stream=True,
            verbose=False,
        )

        detections = []
        for frame_number, result in enumerate(results):
            boxes = result.boxes
            if boxes is None:
                continue
            names = result.names
            frame_boxes = []
            for index, (box, confidence_score) in enumerate(zip(boxes.xyxy.tolist(), boxes.conf.tolist())):
                cls_id = int(boxes.cls[index].item()) if boxes.cls is not None and index < len(boxes.cls) else -1
                frame_boxes.append({
                    "vehicleCategory": names.get(cls_id, str(cls_id)),
                    "confidence": round(float(confidence_score), 4),
                    "frameNumber": frame_number,
                    "bbox": [round(float(value), 2) for value in box],
                })
            for tracked in assign_tracking_ids(frame_boxes, session_key="file"):
                detections.append(tracked)

        return JSONResponse(
            {
                "status": "Completed",
                "cameraId": camera_id,
                "video": {
                    "width": frame_width,
                    "height": frame_height,
                    "fps": fps,
                    "frameCount": frame_count,
                },
                "detections": detections,
                "calibrated": False,
                "speedMeasurements": [],
                "limitations": [
                    "No calibrated ground-plane mapping was configured.",
                    "Speed measurements were not generated.",
                    "Registration plates require a separate OCR pass.",
                ],
            }
        )
    finally:
        try:
            os.unlink(video_path)
        except FileNotFoundError:
            pass


@app.post("/process-file")
def process_file(request: ProcessFileRequest):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="YOLO model is not available. Configure LANELENS_YOLO_MODEL before processing.",
        )

    video_path = Path(request.videoPath).resolve()
    storage_root = os.getenv("LANELENS_STORAGE_ROOT")
    if storage_root:
        allowed_root = Path(storage_root).resolve()
        if allowed_root not in video_path.parents:
            raise HTTPException(status_code=403, detail="Video path is outside the configured storage root.")
    if not video_path.is_file():
        raise HTTPException(status_code=404, detail="Video file was not found.")

    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise HTTPException(status_code=422, detail="The uploaded file could not be opened as video.")
    fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    frame_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    capture.release()

    confidence = max(0.05, min(request.confidence, 0.95))
    assign_tracking_ids([], session_key="file", reset=True)
    results = model.predict(
        source=str(video_path),
        conf=confidence,
        classes=[2, 3, 5, 7],
        stream=True,
        verbose=False,
    )

    detections = []
    output_path = None
    writer = None
    if request.outputPath:
        output_path = Path(request.outputPath).resolve()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        writer = cv2.VideoWriter(
            str(output_path),
            cv2.VideoWriter_fourcc(*"mp4v"),
            fps if fps > 0 else 25.0,
            (frame_width, frame_height),
        )
        if not writer.isOpened():
            writer.release()
            writer = None
            output_path = None

    for frame_number, result in enumerate(results):
        if writer is not None:
            writer.write(result.plot())
        boxes = result.boxes
        if boxes is None:
            continue
        names = result.names
        frame_boxes = []
        for index, (box, confidence_score) in enumerate(
            zip(boxes.xyxy.tolist(), boxes.conf.tolist())
        ):
            cls_id = (
                int(boxes.cls[index].item())
                if boxes.cls is not None and index < len(boxes.cls)
                else -1
            )
            frame_boxes.append({
                "vehicleCategory": names.get(cls_id, str(cls_id)),
                "confidence": round(float(confidence_score), 4),
                "frameNumber": frame_number,
                "bbox": [round(float(value), 2) for value in box],
            })
        for tracked in assign_tracking_ids(frame_boxes, session_key="file"):
            detections.append(tracked)

    if writer is not None:
        writer.release()

    return JSONResponse(
        {
            "status": "Completed",
            "cameraId": request.cameraId,
            "video": {
                "width": frame_width,
                "height": frame_height,
                "fps": fps,
                "frameCount": frame_count,
            },
            "detections": detections,
            "calibrated": False,
            "speedMeasurements": [],
            "outputPath": str(output_path) if output_path else None,
            "limitations": [
                "No calibrated ground-plane mapping was configured.",
                "Speed measurements were not generated.",
                "Registration plates require OCR and human verification.",
            ],
        }
    )
