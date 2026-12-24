import os
import time
from app.services.storage_cleaner import StorageCleanerService


def test_storage_cleaner_detects_and_cleans_expired(tmp_path, monkeypatch):
    test_storage = tmp_path / "test_storage"
    monkeypatch.setattr("app.core.config.settings.STORAGE_DIR", str(test_storage))

    chunk_dir = StorageCleanerService.get_chunk_directory()
    assert os.path.exists(chunk_dir)

    # Create an old chunk directory
    old_dir = os.path.join(chunk_dir, "old_rec_123")
    os.makedirs(old_dir, exist_ok=True)
    with open(os.path.join(old_dir, "chunk_0.webm"), "wb") as f:
        f.write(b"fake audio data" * 100)

    # Set mtime back by 4 hours
    four_hours_ago = time.time() - (4 * 3600)
    os.utime(old_dir, (four_hours_ago, four_hours_ago))

    # Create a fresh chunk directory
    new_dir = os.path.join(chunk_dir, "new_rec_456")
    os.makedirs(new_dir, exist_ok=True)
    with open(os.path.join(new_dir, "chunk_0.webm"), "wb") as f:
        f.write(b"new audio data" * 10)

    # Clean with 2.0 hour threshold
    stats = StorageCleanerService.clean_expired_chunks(max_age_hours=2.0)
    assert stats["cleaned_directories"] == 1
    assert stats["reclaimed_bytes"] > 0
    assert not os.path.exists(old_dir)
    assert os.path.exists(new_dir)


def test_storage_cleaner_disk_space_check():
    has_space, free_mb = StorageCleanerService.check_disk_space_available(min_free_mb=1.0)
    assert isinstance(has_space, bool)
    assert free_mb > 0
