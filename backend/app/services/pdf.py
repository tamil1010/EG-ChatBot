"""PDF-to-image conversion and image normalization service (Phase 2: PyMuPDF)."""

import io
import logging
from pathlib import Path
from typing import Any, Dict, List

from PIL import Image, ImageOps

logger = logging.getLogger(__name__)


def render_document_pages(
    file_bytes: bytes,
    file_type: str,
    output_dir: Path,
    dpi: int = 200,
) -> List[Dict[str, Any]]:
    """
    Convert a PDF into per-page PNG images using PyMuPDF, or normalize an uploaded
    JPG/PNG image into a page-1 PNG image.

    Returns a list of dicts with keys:
      page_number, raw_image_path, width, height
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    normalized_type = file_type.lower().strip()

    if normalized_type == "pdf":
        return _convert_pdf_bytes(file_bytes, output_dir, dpi=dpi)

    if normalized_type in ("jpg", "jpeg", "png"):
        return _normalize_image_bytes(file_bytes, output_dir)

    raise ValueError(f"Unsupported file type for page rendering: {file_type}")


def _convert_pdf_bytes(
    pdf_bytes: bytes,
    output_dir: Path,
    dpi: int = 200,
) -> List[Dict[str, Any]]:
    """Render every page of a PDF buffer to PNG images via PyMuPDF."""
    try:
        try:
            import pymupdf as fitz  # PyMuPDF >= 1.24
        except ImportError:
            import fitz  # PyMuPDF legacy alias
    except ImportError as exc:
        raise RuntimeError(
            "PyMuPDF is not installed. Run `pip install PyMuPDF` from requirements.txt."
        ) from exc

    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"Unable to open PDF document: {exc}") from exc

    try:
        if doc.needs_pass:
            raise ValueError("PDF is password-protected and cannot be processed.")
        if doc.page_count == 0:
            raise ValueError("PDF contains zero pages.")

        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        pages: List[Dict[str, Any]] = []

        for idx in range(doc.page_count):
            page = doc.load_page(idx)
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            page_number = idx + 1
            out_path = output_dir / f"page_{page_number}_raw.png"
            pix.save(str(out_path))
            pages.append(
                {
                    "page_number": page_number,
                    "raw_image_path": str(out_path),
                    "width": int(pix.width),
                    "height": int(pix.height),
                }
            )
            logger.info(
                "Rendered PDF page %d/%d (%dx%d) -> %s",
                page_number,
                doc.page_count,
                pix.width,
                pix.height,
                out_path,
            )
        return pages
    finally:
        doc.close()


def _normalize_image_bytes(
    image_bytes: bytes,
    output_dir: Path,
) -> List[Dict[str, Any]]:
    """Validate and save a JPG/PNG upload as page_1_raw.png (respecting EXIF orientation)."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            rgb = img.convert("RGB")
            width, height = rgb.size
            if width <= 0 or height <= 0:
                raise ValueError("Image has invalid zero dimensions.")
            out_path = output_dir / "page_1_raw.png"
            rgb.save(str(out_path), format="PNG")
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Unreadable or corrupt image file: {exc}") from exc

    logger.info("Normalized image page 1 (%dx%d) -> %s", width, height, out_path)
    return [
        {
            "page_number": 1,
            "raw_image_path": str(out_path),
            "width": int(width),
            "height": int(height),
        }
    ]
