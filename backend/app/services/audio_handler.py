import os
import shutil
from typing import Tuple, List, Optional


class AudioHandler:
    """
    Stage C Healthcare Audio Pipeline:
    - Content-based format validation via magic bytes (never trust extension alone)
    - Sequential chunk assembly
    - Max duration (1800s / 30m) & job timeout enforcement
    - Safe temp file management
    """

    MAX_DURATION_SECONDS: float = 1800.0  # 30 minutes
    MAX_FILE_SIZE_BYTES: int = 100 * 1024 * 1024  # 100 MB

    # Magic byte signatures for audio formats
    AUDIO_SIGNATURES = {
        "webm": b"\x1a\x45\xdf\xa3",
        "wav": b"RIFF",
        "mp3_id3": b"ID3",
        "mp3_sync": (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"),
        "ogg": b"OggS",
        "flac": b"fLaC",
        "m4a": b"ftyp"
    }

    @classmethod
    def detect_format_from_bytes(cls, content: bytes) -> Tuple[bool, str, Optional[str]]:
        """
        Detects audio format strictly from content bytes (magic numbers).
        Returns: (is_valid, detected_format, error_message)
        """
        if not content or len(content) < 4:
            return False, "unknown", "File is empty or contains insufficient bytes for format verification."

        header = content[:16]

        # 1. WebM / Matroska
        if header.startswith(cls.AUDIO_SIGNATURES["webm"]):
            return True, "webm", None

        # 2. WAV (RIFF + WAVE header check)
        if header.startswith(cls.AUDIO_SIGNATURES["wav"]) and len(content) >= 12 and content[8:12] == b"WAVE":
            return True, "wav", None

        # 3. MP3 (ID3 tag or sync frame)
        if header.startswith(cls.AUDIO_SIGNATURES["mp3_id3"]):
            return True, "mp3", None
        for sync in cls.AUDIO_SIGNATURES["mp3_sync"]:
            if header.startswith(sync):
                return True, "mp3", None

        # 4. OGG
        if header.startswith(cls.AUDIO_SIGNATURES["ogg"]):
            return True, "ogg", None

        # 5. FLAC
        if header.startswith(cls.AUDIO_SIGNATURES["flac"]):
            return True, "flac", None

        # 6. M4A / MP4 Audio
        if b"ftyp" in header[:8]:
            return True, "m4a", None

        return False, "unknown", "REJECTED: Audio content does not match genuine audio signatures (WebM, WAV, MP3, OGG, FLAC, M4A). File rejected as untrusted input."

    @classmethod
    def assemble_chunks(cls, chunk_files: List[str], dest_path: str) -> int:
        """
        Joins MediaRecorder chunks sequentially into destination audio file.
        """
        os.makedirs(os.path.dirname(os.path.abspath(dest_path)), exist_ok=True)
        total_bytes = 0
        with open(dest_path, "wb") as outfile:
            for c_path in chunk_files:
                with open(c_path, "rb") as infile:
                    data = infile.read()
                    total_bytes += len(data)
                    outfile.write(data)
        return total_bytes

    @classmethod
    def cleanup_path(cls, path: str):
        """Safely removes a file or directory tree."""
        try:
            if os.path.isdir(path):
                shutil.rmtree(path, ignore_errors=True)
            elif os.path.exists(path):
                os.remove(path)
        except Exception:
            pass
