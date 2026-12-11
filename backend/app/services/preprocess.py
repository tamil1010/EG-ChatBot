"""OpenCV image preprocessing service (Phase 2)."""

import logging
from pathlib import Path
from typing import Any, Dict

import numpy as np

logger = logging.getLogger(__name__)

LOW_BLUR_THRESHOLD = 40.0


def preprocess_page_image(input_path: str, output_path: str) -> Dict[str, Any]:
    """
    Clean an engineering drawing page image using OpenCV:
      1. Grayscale conversion
      2. Non-local means denoising
      3. Contrast enhancement via CLAHE
      4. Adaptive thresholding (handling inverted/dark CAD backgrounds)

    Returns dimensions and basic quality diagnostics.
    """
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is not installed. Run `pip install opencv-python-headless` from requirements.txt."
        ) from exc

    img = cv2.imread(str(input_path), cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        raise ValueError(f"Could not read image for preprocessing: {input_path}")

    height, width = img.shape[:2]

    # 1. Grayscale
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    # Measure sharpness before thresholding to flag very blurry scans gracefully
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    is_low_quality = blur_score < LOW_BLUR_THRESHOLD
    if is_low_quality:
        logger.warning(
            "Low sharpness detected on %s (Laplacian variance=%.2f)",
            input_path,
            blur_score,
        )

    # If the drawing is light lines on a dark CAD background, invert so text is dark-on-light
    if float(np.mean(gray)) < 110.0:
        gray = cv2.bitwise_not(gray)

    # 2. Denoising (preserves thin linework and small text strokes)
    denoised = cv2.fastNlMeansDenoising(
        gray,
        None,
        h=10,
        templateWindowSize=7,
        searchWindowSize=21,
    )

    # 3. Contrast enhancement (CLAHE)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)

    # 4. Adaptive thresholding for crisp black-on-white symbols & labels
    thresholded = cv2.adaptiveThreshold(
        enhanced,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        31,
        10,
    )

    out_file = Path(output_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)
    ok = cv2.imwrite(str(out_file), thresholded)
    if not ok:
        raise RuntimeError(f"Failed to write preprocessed image to {output_path}")

    logger.info(
        "Preprocessed image %s -> %s (%dx%d, blur_score=%.1f)",
        input_path,
        output_path,
        width,
        height,
        blur_score,
    )
    return {
        "output_path": str(out_file),
        "width": int(width),
        "height": int(height),
        "blur_score": blur_score,
        "is_low_quality": is_low_quality,
    }
