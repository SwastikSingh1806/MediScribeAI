import cv2
import numpy as np
import base64
from typing import Dict, Any, Tuple


class ImageProcessingService:
    """
    Digital Image Processing (DIP) Pipeline for Medical Documents & Prescriptions.
    Provides step-by-step OpenCV enhancements:
    1. Grayscale
    2. Auto-Deskew & Rotation
    3. Denoising (Bilateral Filter)
    4. CLAHE Contrast Enhancement
    5. Adaptive Thresholding
    """

    @staticmethod
    def encode_image_base64(image: np.ndarray) -> str:
        _, buffer = cv2.imencode('.png', image)
        return "data:image/png;base64," + base64.b64encode(buffer).decode('utf-8')

    @staticmethod
    def deskew(image: np.ndarray) -> np.ndarray:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if len(image.shape) == 3 else image
        coords = np.column_stack(np.where(gray > 0))
        if len(coords) == 0:
            return image
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle

        # Cap angle to prevent extreme rotation errors on non-text images
        if abs(angle) > 30:
            angle = 0.0

        (h, w) = image.shape[:2]
        center = (w // 2, h // 2)
        M = cv2.getRotationMatrix2D(center, angle, 1.0)
        rotated = cv2.warpAffine(image, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        return rotated

    @classmethod
    def process_pipeline(cls, image_bytes: bytes) -> Dict[str, Any]:
        # Step 1: Decode
        np_arr = np.frombuffer(image_bytes, np.uint8)
        original = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if original is None:
            raise ValueError("Invalid or corrupted image format")

        # Step 2: Auto-Deskew
        deskewed = cls.deskew(original)

        # Step 3: Grayscale
        gray = cv2.cvtColor(deskewed, cv2.COLOR_BGR2GRAY)

        # Step 4: Bilateral Denoise (preserves sharp text edges while removing sensor grain)
        denoised = cv2.bilateralFilter(gray, d=9, sigmaColor=75, sigmaSpace=75)

        # Step 5: CLAHE (Contrast Limited Adaptive Histogram Equalization)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        contrast_enhanced = clahe.apply(denoised)

        # Step 6: Adaptive Thresholding
        thresholded = cv2.adaptiveThreshold(
            contrast_enhanced,
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY,
            11,
            2
        )

        return {
            "dimensions": {"width": original.shape[1], "height": original.shape[0]},
            "steps": {
                "original": cls.encode_image_base64(original),
                "grayscale": cls.encode_image_base64(gray),
                "denoised": cls.encode_image_base64(denoised),
                "clahe": cls.encode_image_base64(contrast_enhanced),
                "thresholded": cls.encode_image_base64(thresholded),
            },
            "final_enhanced_image": thresholded
        }
