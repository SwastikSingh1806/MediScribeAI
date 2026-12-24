"""
Automated Disk Storage Hygiene and Chunk Garbage Collector.

Protects hospital and clinic servers from disk exhaustion:
- Purges orphaned audio chunk directories from interrupted/abandoned uploads.
- Pre-flight storage capacity checks before accepting multi-megabyte audio files.
"""

import os
import time
import shutil
import logging
from typing import Dict, Any, Tuple
from app.core.config import settings

logger = logging.getLogger("mediscribe.storage_cleaner")


class StorageCleanerService:
    """
    Service for automated disk maintenance, chunk cleanup, and capacity guarding.
    """

    @classmethod
    def get_chunk_directory(cls) -> str:
        chunk_dir = os.path.join(settings.STORAGE_DIR, "chunks")
        os.makedirs(chunk_dir, exist_ok=True)
        return chunk_dir

    @classmethod
    def clean_expired_chunks(cls, max_age_hours: float = 2.0) -> Dict[str, Any]:
        """
        Scans chunk directory and purges subdirectories older than max_age_hours.
        Returns metrics on reclaimed bytes and removed directories.
        """
        chunk_dir = cls.get_chunk_directory()
        cutoff_seconds = time.time() - (max_age_hours * 3600.0)
        cleaned_dirs = 0
        reclaimed_bytes = 0

        if not os.path.exists(chunk_dir):
            return {"cleaned_directories": 0, "reclaimed_bytes": 0}

        try:
            for entry in os.scandir(chunk_dir):
                if entry.is_dir():
                    try:
                        stat = entry.stat()
                        # If directory was last modified before cutoff
                        if stat.st_mtime < cutoff_seconds:
                            # Calculate size before removal
                            dir_size = 0
                            for root, _, files in os.walk(entry.path):
                                for f in files:
                                    fp = os.path.join(root, f)
                                    try:
                                        dir_size += os.path.getsize(fp)
                                    except OSError:
                                        pass
                            shutil.rmtree(entry.path, ignore_errors=True)
                            cleaned_dirs += 1
                            reclaimed_bytes += dir_size
                            logger.info(f"Purged orphaned audio chunk folder: {entry.name} ({dir_size} bytes)")
                    except Exception as e:
                        logger.warning(f"Failed to inspect/clean chunk dir {entry.path}: {e}")
        except Exception as e:
            logger.error(f"Error during chunk directory scan: {e}")

        return {
            "cleaned_directories": cleaned_dirs,
            "reclaimed_bytes": reclaimed_bytes,
            "reclaimed_mb": round(reclaimed_bytes / (1024 * 1024), 2)
        }

    @classmethod
    def check_disk_space_available(cls, min_free_mb: float = 200.0) -> Tuple[bool, float]:
        """
        Pre-flight check to verify that minimum free disk space is available.
        Returns (is_sufficient, free_mb).
        """
        try:
            target_path = settings.STORAGE_DIR
            if not os.path.exists(target_path):
                os.makedirs(target_path, exist_ok=True)
            total, used, free = shutil.disk_usage(target_path)
            free_mb = free / (1024 * 1024)
            is_sufficient = free_mb >= min_free_mb
            if not is_sufficient:
                logger.error(f"Low disk space alert on storage volume: {free_mb:.1f} MB remaining (minimum {min_free_mb} MB required).")
            return is_sufficient, free_mb
        except Exception as e:
            logger.warning(f"Could not check disk usage: {e}")
            return True, 9999.0
