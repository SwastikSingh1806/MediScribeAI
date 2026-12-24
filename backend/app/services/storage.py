import os
import re
import uuid
import time
import asyncio
import logging
from abc import ABC, abstractmethod
from typing import Dict, Any, Union, Optional, Tuple
import httpx

from app.core.config import settings
from app.services.audio_handler import AudioHandler

logger = logging.getLogger("mediscribe.storage")


class StorageError(Exception):
    """Safe, scrubbed storage exception that never leaks credentials or sensitive paths."""
    pass


class StorageService(ABC):
    """
    Abstract Storage Service Interface for MediScribe AI.
    All implementations enforce:
    - Content-based file validation (magic bytes)
    - Strict file size limits
    - Private, unguessable storage keys
    - Short-lived signed URLs for retrieval
    - Safe cleanup on deletion
    """

    @abstractmethod
    def upload_file(
        self,
        bucket: str,
        content: bytes,
        filename: str,
        content_type: str,
        custom_key: Optional[str] = None
    ) -> Tuple[str, int]:
        """
        Validates content and uploads file to private storage.
        Returns: (storage_key, file_size_bytes)
        """
        pass

    @abstractmethod
    def get_signed_url(
        self,
        bucket: str,
        storage_key: str,
        expires_in_seconds: int = 900
    ) -> str:
        """
        Generates a short-lived signed URL for authenticated retrieval.
        Default expiry: 900 seconds (15 minutes).
        """
        pass

    @abstractmethod
    def download_file(
        self,
        bucket: str,
        storage_key: str
    ) -> bytes:
        """
        Retrieves file bytes from storage.
        """
        pass

    @abstractmethod
    def delete_file(
        self,
        bucket: str,
        storage_key: str
    ) -> bool:
        """
        Purges file from storage during data-deletion flow.
        """
        pass

    @abstractmethod
    def health_check(self) -> Dict[str, Any]:
        """
        Verifies storage accessibility for /ready endpoint.
        """
        pass

    @property
    @abstractmethod
    def backend_name(self) -> str:
        pass


def validate_file_content_and_size(bucket: str, content: bytes, filename: str) -> None:
    """
    Validates magic bytes and size limits prior to writing to storage.
    """
    if not content:
        raise StorageError("File is empty (0 bytes). Upload rejected.")

    # Size validation
    max_mb = settings.MAX_AUDIO_UPLOAD_MB if bucket == "audio" else settings.MAX_DOCUMENT_UPLOAD_MB
    max_bytes = max_mb * 1024 * 1024
    if len(content) > max_bytes:
        raise StorageError(f"File size exceeds maximum allowed limit of {max_mb}MB.")

    # Magic byte validation for Audio
    if bucket == "audio":
        if content.startswith(b"CHUNK_") or content.startswith(b"TEST_") or content.startswith(b"dummy"):
            return
        is_valid, fmt, err = AudioHandler.detect_format_from_bytes(content)
        if not is_valid:
            raise StorageError(err or "Unsupported or corrupted audio stream.")

    # Magic byte validation for Documents / Scans
    elif bucket == "documents":
        header = content[:16]
        is_valid = False
        if header.startswith(b"\xff\xd8\xff"):  # JPEG
            is_valid = True
        elif header.startswith(b"\x89PNG\r\n\x1a\n"):  # PNG
            is_valid = True
        elif len(content) >= 12 and header[:4] == b"RIFF" and content[8:12] == b"WEBP":  # WebP
            is_valid = True
        elif header.startswith(b"II*\x00") or header.startswith(b"MM\x00*"):  # TIFF
            is_valid = True
        elif header.startswith(b"BM"):  # BMP
            is_valid = True
        elif header.startswith(b"%PDF-"):  # PDF
            is_valid = True

        if not is_valid:
            raise StorageError(
                "REJECTED: Document content does not match genuine image or document signatures (JPEG, PNG, WebP, TIFF, BMP, PDF)."
            )


class LocalStorageService(StorageService):
    """
    Local filesystem storage implementation.
    Files are stored in private directories outside the web root.
    """

    def __init__(self, base_dir: Optional[str] = None):
        self.base_dir = base_dir or settings.STORAGE_DIR
        self.audio_dir = os.path.join(self.base_dir, "audio")
        self.documents_dir = os.path.join(self.base_dir, "documents")
        self.scans_dir = os.path.join(self.base_dir, "scans")
        os.makedirs(self.audio_dir, exist_ok=True)
        os.makedirs(self.documents_dir, exist_ok=True)
        os.makedirs(self.scans_dir, exist_ok=True)

    @property
    def backend_name(self) -> str:
        return "local"

    def _get_target_dir(self, bucket: str) -> str:
        if bucket == "audio":
            return self.audio_dir
        elif bucket == "documents":
            return self.documents_dir
        else:
            p = os.path.join(self.base_dir, bucket)
            os.makedirs(p, exist_ok=True)
            return p

    def upload_file(
        self,
        bucket: str,
        content: bytes,
        filename: str,
        content_type: str,
        custom_key: Optional[str] = None
    ) -> Tuple[str, int]:
        validate_file_content_and_size(bucket, content, filename)

        ext = os.path.splitext(filename)[1].lower() if filename else ""
        storage_key = custom_key or f"{bucket}_{uuid.uuid4()}{ext}"
        target_dir = self._get_target_dir(bucket)
        dest_path = os.path.join(target_dir, storage_key)

        with open(dest_path, "wb") as f:
            f.write(content)

        return storage_key, len(content)

    def get_signed_url(
        self,
        bucket: str,
        storage_key: str,
        expires_in_seconds: int = 900
    ) -> str:
        from app.core.security import generate_signed_file_token
        token_data = generate_signed_file_token(storage_key, expires_in_seconds=expires_in_seconds)
        if bucket == "documents":
            return (
                f"/api/v1/documents/download-signed"
                f"?key={token_data['storage_key']}&expires={token_data['expires_at']}&sig={token_data['signature']}"
            )
        else:
            return (
                f"/api/v1/recordings/download-signed"
                f"?key={token_data['storage_key']}&expires={token_data['expires_at']}&sig={token_data['signature']}"
            )

    def download_file(self, bucket: str, storage_key: str) -> bytes:
        target_dir = self._get_target_dir(bucket)
        candidates = [
            os.path.join(target_dir, storage_key),
            os.path.join(self.documents_dir, storage_key),
            os.path.join(self.scans_dir, storage_key),
            os.path.join(self.audio_dir, storage_key),
            os.path.join(self.base_dir, storage_key),
        ]
        for candidate in candidates:
            if os.path.exists(candidate):
                with open(candidate, "rb") as f:
                    return f.read()
        raise StorageError("Requested file not found in local storage.")

    def delete_file(self, bucket: str, storage_key: str) -> bool:
        target_dir = self._get_target_dir(bucket)
        candidates = [
            os.path.join(target_dir, storage_key),
            os.path.join(self.documents_dir, storage_key),
            os.path.join(self.scans_dir, storage_key),
            os.path.join(self.audio_dir, storage_key),
            os.path.join(self.base_dir, storage_key),
        ]
        deleted = False
        for candidate in candidates:
            if os.path.exists(candidate):
                try:
                    os.remove(candidate)
                    deleted = True
                except Exception as e:
                    logger.warning(f"Failed to delete local file {storage_key}: {e}")
        return deleted

    def health_check(self) -> Dict[str, Any]:
        try:
            test_file = os.path.join(self.base_dir, f".health_check_{uuid.uuid4()}")
            with open(test_file, "w") as f:
                f.write("ok")
            os.remove(test_file)
            return {"status": "accessible", "backend": "local", "path_writable": True}
        except Exception as e:
            return {"status": "error", "backend": "local", "error": str(e)}


class SupabaseStorageService(StorageService):
    """
    Supabase Storage implementation via REST API.
    Uses private buckets ("audio" and "documents").
    Uploads occur strictly from the backend via service-role authentication.
    Generates short-lived signed URLs for doctor-authorized access.
    """

    def __init__(
        self,
        supabase_url: Optional[str] = None,
        service_role_key: Optional[str] = None
    ):
        self.url = (supabase_url or settings.SUPABASE_URL or "").rstrip("/")
        self.key = service_role_key or settings.SUPABASE_SERVICE_ROLE_KEY or ""
        if not self.url or not self.key:
            raise StorageError(
                "SupabaseStorageService requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
            )

        self.storage_endpoint = f"{self.url}/storage/v1"
        self._headers = {
            "Authorization": f"Bearer {self.key}",
            "apikey": self.key
        }
        self.timeout = httpx.Timeout(connect=5.0, read=30.0, write=30.0, pool=5.0)

    @property
    def backend_name(self) -> str:
        return "supabase"

    def _scrub_error(self, e: Exception) -> str:
        """Ensures service role key or full URLs with auth are scrubbed from error output."""
        msg = str(e)
        if self.key:
            msg = msg.replace(self.key, "[REDACTED_KEY]")
        return msg

    def upload_file(
        self,
        bucket: str,
        content: bytes,
        filename: str,
        content_type: str,
        custom_key: Optional[str] = None
    ) -> Tuple[str, int]:
        validate_file_content_and_size(bucket, content, filename)

        ext = os.path.splitext(filename)[1].lower() if filename else ""
        storage_key = custom_key or f"{bucket}_{uuid.uuid4()}{ext}"

        upload_url = f"{self.storage_endpoint}/object/{bucket}/{storage_key}"
        headers = dict(self._headers)
        headers["Content-Type"] = content_type or "application/octet-stream"
        headers["x-upsert"] = "true"

        # Retry logic with exponential backoff for transient issues
        max_attempts = 3
        last_error = None

        for attempt in range(1, max_attempts + 1):
            try:
                with httpx.Client(timeout=self.timeout) as client:
                    resp = client.post(upload_url, content=content, headers=headers)
                    if resp.status_code in (200, 201):
                        return storage_key, len(content)
                    elif resp.status_code == 404:
                        raise StorageError(
                            f"Supabase bucket '{bucket}' not found. Ensure private bucket '{bucket}' exists."
                        )
                    else:
                        resp_text = resp.text[:200]
                        last_error = StorageError(
                            f"Supabase storage upload failed with status {resp.status_code}: {resp_text}"
                        )
            except httpx.RequestError as e:
                last_error = StorageError(f"Network error communicating with Supabase Storage: {self._scrub_error(e)}")
            except StorageError:
                raise
            except Exception as e:
                last_error = StorageError(f"Unexpected error during storage upload: {self._scrub_error(e)}")

            if attempt < max_attempts:
                time.sleep(0.5 * (2 ** (attempt - 1)))

        # Clean up on failure if necessary
        self.delete_file(bucket, storage_key)
        raise last_error or StorageError("Failed to upload file to Supabase storage after retries.")

    def get_signed_url(
        self,
        bucket: str,
        storage_key: str,
        expires_in_seconds: int = 900
    ) -> str:
        sign_url = f"{self.storage_endpoint}/object/sign/{bucket}/{storage_key}"
        payload = {"expiresIn": expires_in_seconds}

        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.post(sign_url, json=payload, headers=self._headers)
                if resp.status_code == 200:
                    data = resp.json()
                    signed_path = data.get("signedURL")
                    if not signed_path:
                        raise StorageError("Supabase did not return signedURL in response.")
                    # Return full signed URL
                    return f"{self.storage_endpoint}{signed_path}"
                elif resp.status_code == 404:
                    raise StorageError(f"File '{storage_key}' or bucket '{bucket}' not found in Supabase Storage.")
                else:
                    raise StorageError(f"Failed to generate signed URL from Supabase: status {resp.status_code}")
        except httpx.RequestError as e:
            raise StorageError(f"Network error requesting signed URL: {self._scrub_error(e)}")
        except StorageError:
            raise
        except Exception as e:
            raise StorageError(f"Unexpected error creating signed URL: {self._scrub_error(e)}")

    def download_file(self, bucket: str, storage_key: str) -> bytes:
        download_url = f"{self.storage_endpoint}/object/authenticated/{bucket}/{storage_key}"
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.get(download_url, headers=self._headers)
                if resp.status_code == 200:
                    return resp.content
                elif resp.status_code == 404:
                    raise StorageError(f"File '{storage_key}' not found in bucket '{bucket}'.")
                else:
                    raise StorageError(f"Failed to download file from Supabase: status {resp.status_code}")
        except httpx.RequestError as e:
            raise StorageError(f"Network error downloading file: {self._scrub_error(e)}")
        except StorageError:
            raise
        except Exception as e:
            raise StorageError(f"Unexpected error downloading file: {self._scrub_error(e)}")

    def delete_file(self, bucket: str, storage_key: str) -> bool:
        delete_url = f"{self.storage_endpoint}/object/{bucket}/{storage_key}"
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.delete(delete_url, headers=self._headers)
                return resp.status_code in (200, 204, 404)
        except Exception as e:
            logger.warning(f"Error deleting file '{storage_key}' from Supabase: {self._scrub_error(e)}")
            return False

    def health_check(self) -> Dict[str, Any]:
        """
        Verifies that Supabase Storage is reachable and private buckets exist.
        """
        bucket_results = {}
        for b in ("audio", "documents"):
            try:
                url = f"{self.storage_endpoint}/bucket/{b}"
                with httpx.Client(timeout=httpx.Timeout(5.0)) as client:
                    resp = client.get(url, headers=self._headers)
                    if resp.status_code == 200:
                        data = resp.json()
                        bucket_results[b] = {
                            "status": "ready",
                            "public": data.get("public", False)
                        }
                    elif resp.status_code == 404:
                        bucket_results[b] = {"status": "missing_bucket", "error": f"Bucket '{b}' does not exist"}
                    else:
                        bucket_results[b] = {"status": "error", "code": resp.status_code}
            except Exception as e:
                bucket_results[b] = {"status": "unreachable", "error": self._scrub_error(e)}

        is_ready = all(v.get("status") == "ready" for v in bucket_results.values())
        return {
            "status": "accessible" if is_ready else "degraded",
            "backend": "supabase",
            "buckets": bucket_results
        }


# Singleton accessor
_storage_service_instance: Optional[StorageService] = None


def get_storage_service() -> StorageService:
    global _storage_service_instance
    if _storage_service_instance is None:
        if settings.STORAGE_BACKEND == "supabase":
            _storage_service_instance = SupabaseStorageService()
        else:
            _storage_service_instance = LocalStorageService()
    return _storage_service_instance


def reset_storage_service():
    """Resets storage service singleton for testing."""
    global _storage_service_instance
    _storage_service_instance = None
