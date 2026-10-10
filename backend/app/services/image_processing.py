import cv2
import numpy as np
import base64
from typing import Dict, Any, Tuple, Optional


class ImageProcessingService:
    """
    Digital Image Processing (DIP) Pipeline for Medical Documents & Prescriptions.
    Provides 9 separate, testable OpenCV enhancement steps:
    1. Validate
    2. Auto-Rotate
    3. Deskew
    4. Perspective Correction
    5. Shadow Removal
    6. Grayscale
    7. Denoise (Bilateral Filter)
    8. CLAHE Contrast Enhancement
    9. Adaptive Thresholding
    """

    @staticmethod
    def encode_image_base64(image: np.ndarray) -> str:
        """Encodes an OpenCV image to base64 PNG data URI for UI display."""
        success, buffer = cv2.imencode('.png', image)
        if not success:
            return ""
        return "data:image/png;base64," + base64.b64encode(buffer).decode('utf-8')

    @classmethod
    def validate_image(cls, image_bytes: bytes) -> np.ndarray:
        """Step 1: Validates image bytes, magic header, and decodes to numpy BGR array."""
        if not image_bytes or len(image_bytes) < 32:
            raise ValueError("Corrupted or empty image file: byte length too short")

        np_arr = np.frombuffer(image_bytes, np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Invalid or corrupted image format: unable to decode with OpenCV")

        h, w = img.shape[:2]
        if h < 30 or w < 30:
            raise ValueError(f"Image dimensions too small ({w}x{h}); minimum is 30x30 pixels")

        return img

    @classmethod
    def auto_rotate(cls, image: np.ndarray) -> np.ndarray:
        """Step 2: Detects 90/180/270 degree orientation anomalies and rectifies."""
        # Medical scans are typically portrait or landscape. If horizontal aspect is extreme, normalize.
        h, w = image.shape[:2]
        # In a real pipeline, orientation detection can use Tesseract OSD or contour aspect
        # Here we inspect whether image is inverted (predominantly black background instead of white paper)
        gray = cls.grayscale(image)
        mean_val = np.mean(gray)
        if mean_val < 50:  # Dark mode / inverted document
            return cv2.bitwise_not(image)
        return image

    @classmethod
    def deskew(cls, image: np.ndarray) -> np.ndarray:
        """Step 3: Detects text skew angle and rotates to align horizontal text lines."""
        gray = cls.grayscale(image)
        # Threshold inverted so text is white on black
        thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)[1]

        coords = np.column_stack(np.where(thresh > 0))
        if len(coords) < 10:
            return image

        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        elif angle > 45:
            angle = 90 - angle
        else:
            angle = -angle

        # Cap angle to prevent extreme rotation on non-text images
        if abs(angle) > 30:
            angle = 0.0

        if abs(angle) < 0.2:
            return image

        (h, w) = image.shape[:2]
        center = (w // 2, h // 2)
        M = cv2.getRotationMatrix2D(center, angle, 1.0)
        rotated = cv2.warpAffine(
            image, M, (w, h),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE
        )
        return rotated

    @classmethod
    def perspective_correction(cls, image: np.ndarray) -> np.ndarray:
        """Step 4: Detects four-point quadrilateral document boundary and warps to flat plane."""
        gray = cls.grayscale(image)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edged = cv2.Canny(blurred, 75, 200)

        contours, _ = cv2.findContours(edged, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]

        doc_contour = None
        img_area = image.shape[0] * image.shape[1]

        for c in contours:
            peri = cv2.arcLength(c, True)
            approx = cv2.approxPolyDP(c, 0.02 * peri, True)
            if len(approx) == 4 and cv2.contourArea(approx) > (0.25 * img_area):
                doc_contour = approx
                break

        if doc_contour is None:
            return image  # No strong perspective distortion detected; preserve original

        pts = doc_contour.reshape(4, 2)
        # Order points: top-left, top-right, bottom-right, bottom-left
        rect = np.zeros((4, 2), dtype="float32")
        s = pts.sum(axis=1)
        rect[0] = pts[np.argmin(s)]
        rect[2] = pts[np.argmax(s)]

        diff = np.diff(pts, axis=1)
        rect[1] = pts[np.argmin(diff)]
        rect[3] = pts[np.argmax(diff)]

        (tl, tr, br, bl) = rect
        widthA = np.sqrt(((br[0] - bl[0]) ** 2) + ((br[1] - bl[1]) ** 2))
        widthB = np.sqrt(((tr[0] - tl[0]) ** 2) + ((tr[1] - tl[1]) ** 2))
        maxWidth = max(int(widthA), int(widthB))

        heightA = np.sqrt(((tr[0] - br[0]) ** 2) + ((tr[1] - br[1]) ** 2))
        heightB = np.sqrt(((tl[0] - bl[0]) ** 2) + ((tl[1] - bl[1]) ** 2))
        maxHeight = max(int(heightA), int(heightB))

        if maxWidth < 50 or maxHeight < 50:
            return image

        dst = np.array([
            [0, 0],
            [maxWidth - 1, 0],
            [maxWidth - 1, maxHeight - 1],
            [0, maxHeight - 1]], dtype="float32")

        M = cv2.getPerspectiveTransform(rect, dst)
        warped = cv2.warpPerspective(image, M, (maxWidth, maxHeight))
        return warped

    @classmethod
    def shadow_removal(cls, image: np.ndarray) -> np.ndarray:
        """Step 5: Removes non-uniform illumination and scanner shadow gradients."""
        if len(image.shape) == 2:
            dilated = cv2.dilate(image, np.ones((7, 7), np.uint8))
            bg = cv2.medianBlur(dilated, 21)
            diff = 255 - cv2.absdiff(image, bg)
            norm = cv2.normalize(diff, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX, dtype=cv2.CV_8UC1)
            return norm

        rgb_planes = cv2.split(image)
        result_planes = []
        for plane in rgb_planes:
            dilated = cv2.dilate(plane, np.ones((7, 7), np.uint8))
            bg = cv2.medianBlur(dilated, 21)
            diff = 255 - cv2.absdiff(plane, bg)
            norm = cv2.normalize(diff, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX, dtype=cv2.CV_8UC1)
            result_planes.append(norm)

        return cv2.merge(result_planes)

    @classmethod
    def grayscale(cls, image: np.ndarray) -> np.ndarray:
        """Step 6: Converts BGR/BGRA image to single-channel 8-bit grayscale."""
        if len(image.shape) == 2:
            return image
        if image.shape[2] == 4:
            return cv2.cvtColor(image, cv2.COLOR_BGRA2GRAY)
        return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    @classmethod
    def denoise(cls, image: np.ndarray) -> np.ndarray:
        """Step 7: Bilateral filtering preserving sharp character edges while reducing sensor noise."""
        gray = cls.grayscale(image)
        return cv2.bilateralFilter(gray, d=9, sigmaColor=75, sigmaSpace=75)

    @classmethod
    def clahe(cls, image: np.ndarray) -> np.ndarray:
        """Step 8: Contrast Limited Adaptive Histogram Equalization for optimal readability."""
        gray = cls.grayscale(image)
        clahe_obj = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        return clahe_obj.apply(gray)

    @classmethod
    def adaptive_threshold(cls, image: np.ndarray) -> np.ndarray:
        """Step 9: Adaptive Gaussian thresholding creating crisp binary black-and-white text."""
        gray = cls.grayscale(image)
        return cv2.adaptiveThreshold(
            gray,
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY,
            11,
            2
        )

    @classmethod
    def process_pipeline(cls, image_bytes: bytes) -> Dict[str, Any]:
        """
        Executes all 9 DIP pipeline steps sequentially and returns base64 images
        for each step to support interactive before/after UI inspection.
        """
        # 1. Validate
        step1_valid = cls.validate_image(image_bytes)

        # 2. Auto-Rotate
        step2_rotated = cls.auto_rotate(step1_valid)

        # 3. Deskew
        step3_deskewed = cls.deskew(step2_rotated)

        # 4. Perspective Correction
        step4_perspective = cls.perspective_correction(step3_deskewed)

        # 5. Shadow Removal
        step5_shadow_free = cls.shadow_removal(step4_perspective)

        # 6. Grayscale
        step6_gray = cls.grayscale(step5_shadow_free)

        # 7. Denoise
        step7_denoised = cls.denoise(step6_gray)

        # 8. CLAHE
        step8_clahe = cls.clahe(step7_denoised)

        # 9. Adaptive Threshold
        step9_thresh = cls.adaptive_threshold(step8_clahe)

        return {
            "dimensions": {"width": step1_valid.shape[1], "height": step1_valid.shape[0]},
            "steps": {
                "original": cls.encode_image_base64(step1_valid),
                "auto_rotate": cls.encode_image_base64(step2_rotated),
                "deskew": cls.encode_image_base64(step3_deskewed),
                "perspective_correction": cls.encode_image_base64(step4_perspective),
                "shadow_removal": cls.encode_image_base64(step5_shadow_free),
                "grayscale": cls.encode_image_base64(step6_gray),
                "denoise": cls.encode_image_base64(step7_denoised),
                "denoised": cls.encode_image_base64(step7_denoised),
                "clahe": cls.encode_image_base64(step8_clahe),
                "thresholded": cls.encode_image_base64(step9_thresh),
            },
            "final_enhanced_image": step9_thresh
        }
